/// <reference types="vite/client" />
// Ask mode: "what is this?" and "how do I…?" answered by Claude from the docs baked into the build.
// The README and every PRD are bundled at build time (packaged builds don't ship docs/), and the
// question runs as a tool-less one-turn query with the person's own Claude Code sign-in (decision 0001).
import { homedir } from 'node:os'
import { app, ipcMain } from 'electron'
import { ASK_SYSTEM, askPrompt, type AskDoc, type AskRequest } from '@shared/uiAsk'
import { SETTINGS_INDEX } from '../renderer/src/settingsSearch'
import { claudeSdkExecutable } from './claudeBinary'
import readme from '../../README.md?raw'

const prds = import.meta.glob('../../docs/prd/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export const ASK_DOCS: AskDoc[] = Object.entries(prds)
  .filter(([path]) => !path.endsWith('/TEMPLATE.md'))
  .map(([path, text]) => ({ name: path.replace(/^.*\/docs\//, ''), text }))

export function registerUiAsk() {
  ipcMain.handle('uiComment:ask', async (_e, req: AskRequest): Promise<string> => {
    if (!req?.question?.trim() && !req?.element) throw new Error('Ask a question first')
    const prompt = askPrompt(req, { readme, docs: ASK_DOCS, settings: SETTINGS_INDEX, version: app.getVersion() })
    const { query } = await import('@anthropic-ai/claude-agent-sdk')
    const q = query({
      prompt,
      options: {
        pathToClaudeCodeExecutable: claudeSdkExecutable(),
        model: 'sonnet',
        systemPrompt: ASK_SYSTEM,
        tools: [],
        maxTurns: 1,
        cwd: homedir(),
        persistSession: false,
        settingSources: []
      } as never
    })
    let text = ''
    for await (const m of q as AsyncIterable<any>) {
      if (m.type === 'assistant') for (const b of m.message?.content ?? []) if (b.type === 'text') text += b.text
      if (m.type === 'result' && m.is_error) throw new Error(m.result || 'Claude could not answer')
    }
    return text.trim() || "Couldn't find an answer in the docs."
  })
}
