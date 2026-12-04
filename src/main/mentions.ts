import { tmpdir } from 'node:os'
import { parseMentions, type MentionsResult } from '@shared/homeRecent'
import { claudeSdkExecutable } from './claudeBinary'

/**
 * Home's "Mentioned in Slack and Notion" row. Choo Choo never signs in to Slack or Notion for this
 * and never sees their tokens (decisions 0001 and 0003): a short Claude Code run with the person's
 * own settings uses the Slack and Notion MCP tools Claude Code already has (claude.ai connectors or
 * servers they added), reads only, and replies with a JSON list of links. See docs/prd/home-recent.md.
 */

export const MENTIONS_PROMPT = `List what mentions me or waits on me in Slack and Notion, so I can pick it up.

Use only your Slack and Notion MCP tools, and only to search and read. Never post, react, edit or create anything.
Look at the last 3 days: Slack threads where someone @-mentioned me or messaged me directly and I haven't replied, and Notion pages or tasks assigned to me, or that mention me, that changed in that time. Skip anything already resolved or done. At most 8 items, most recent first. If you have no Slack tools or no Notion tools, skip that source.

Reply with only JSON, no other text:
{"sources":["slack","notion"],"items":[{"source":"slack","title":"one line saying what is asked of me","url":"https://…","where":"#channel or database","who":"who asked","at":"ISO time"}]}
"sources" lists the sources you had tools for.`

/** Read-only verbs a tool name may contain. Anything else (send, post, create, update, delete, react…) is refused. */
const READ = /(search|read|fetch|get|list|query|view|find|history|replies|info|profile|lookup)/i
const WRITE = /(send|post|create|update|delete|remove|add|edit|write|react|upload|move|archive|set|schedule|invite|join|draft|comment|complete|resolve|restore|duplicate|spawn|stop)/i

/** Whether the mentions run may call this tool: a Slack or Notion MCP tool that only reads. */
export function allowedMentionTool(name: string): boolean {
  if (!/^mcp__/.test(name) || !/(slack|notion)/i.test(name)) return false
  const verb = name.split('__').slice(2).join('__')
  return READ.test(verb) && !WRITE.test(verb)
}

const TTL = 15 * 60_000
let cached: MentionsResult | null = null
let running: Promise<MentionsResult> | null = null

/** The cached list when it is fresh, otherwise a new run. `force` always runs. One run at a time. */
export function mentions(env: Record<string, string>, force = false): Promise<MentionsResult> {
  if (!force && cached && Date.now() - cached.at < TTL) return Promise.resolve(cached)
  running ??= run(env).finally(() => (running = null))
  return running
}

/** The last list, without running anything (null when there is none yet). */
export function cachedMentions(): MentionsResult | null {
  return cached
}

async function run(env: Record<string, string>): Promise<MentionsResult> {
  const at = Date.now()
  try {
    const { query } = await import('@anthropic-ai/claude-agent-sdk')
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 120_000)
    const q = query({
      prompt: MENTIONS_PROMPT,
      options: {
        pathToClaudeCodeExecutable: claudeSdkExecutable(),
        cwd: tmpdir(),
        model: 'haiku',
        maxTurns: 12,
        // No built-in tools (files, shell, web): only MCP tools, and canUseTool lets through only read-only Slack/Notion ones.
        tools: [],
        persistSession: false,
        // The person's own Claude Code settings, so their Slack and Notion connectors load.
        settingSources: ['user'],
        abortController: abort,
        canUseTool: async (toolName: string, input: unknown) =>
          allowedMentionTool(toolName) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'Only read-only Slack and Notion tools are allowed here.' },
        env: { ...process.env, ...env }
      } as never
    })
    let text = ''
    try {
      for await (const m of q as AsyncIterable<any>) {
        if (m.type === 'assistant') {
          text = ''
          for (const b of m.message?.content ?? []) if (b.type === 'text') text += b.text
        }
      }
    } finally {
      clearTimeout(timer)
    }
    let json: unknown = null
    try {
      json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
    } catch {
      /* no JSON: nothing found */
    }
    const { items, sources } = parseMentions(json)
    cached = { items, sources, at }
  } catch (e) {
    cached = { items: cached?.items ?? [], sources: cached?.sources ?? [], at, error: (e as Error).message || String(e) }
  }
  return cached
}
