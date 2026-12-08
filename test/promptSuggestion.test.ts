import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Chat, Workspace } from '../src/shared/types'
import { cleanSuggestion, shownSuggestion, waitsForSuggestion } from '../src/shared/promptSuggestion'

const home = mkdtempSync(join(tmpdir(), 'choo-suggest-'))
vi.mock('electron', () => ({ app: { getPath: () => home } }))
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof import('node:os')>()), homedir: () => home }))
vi.mock('../src/main/claudeBinary', () => ({ claudeExecutable: () => '/nonexistent/claude', claudeSdkExecutable: () => '/nonexistent/claude' }))
vi.mock('../src/main/git', () => ({ snapshot: async () => null }))

/**
 * A stand-in for Claude Code as the real one behaves (checked against Claude Code 2.1.335): the
 * suggestion comes about a second after the result, and only if the input is still open then.
 */
let options: Record<string, unknown> = {}
let inputClosedAt = 0
let suggestAfterMs = 20
let suggestion: string | null = 'Run the tests'
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: ({ prompt, options: o }: { prompt: AsyncIterable<unknown>; options: Record<string, unknown> }) => {
    options = o
    inputClosedAt = 0
    let closed = false
    const box: { wake?: () => void } = {}
    void (async () => {
      for await (const _ of prompt);
      closed = true
      inputClosedAt = Date.now()
      box.wake?.()
    })()
    return {
      interrupt: async () => {},
      async *[Symbol.asyncIterator]() {
        yield { type: 'system', subtype: 'init', session_id: 's1' }
        yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } }
        yield { type: 'result', subtype: 'success', is_error: false, session_id: 's1' }
        const timer = new Promise<'suggest'>((r) => setTimeout(() => r('suggest'), suggestAfterMs))
        const gone = new Promise<'closed'>((r) => (closed ? r('closed') : (box.wake = () => r('closed'))))
        const first = await Promise.race([timer, gone])
        if (first === 'suggest' && o.promptSuggestions && suggestion) yield { type: 'prompt_suggestion', suggestion, uuid: 'u1', session_id: 's1' }
        if (!closed) await gone
      }
    }
  }
}))

const store = await import('../src/main/store')
store.load()
const agent = await import('../src/main/agent')
const ws: Workspace = { id: 'ws1', repoId: 'r1', path: home, branch: 'main', baseRef: 'origin/main', title: 'Sample', status: 'idle' } as unknown as Workspace

function newChat(id: string, resumed = true): Chat {
  const chat = { id, workspaceId: ws.id, title: 'Fix the login form', model: 'opus', status: 'idle', permission: 'full', ...(resumed ? { sdkSessionId: 's0' } : {}) } as unknown as Chat
  store.get().chats.push(chat)
  return chat
}

beforeEach(() => {
  suggestAfterMs = 20
  suggestion = 'Run the tests'
  store.get().settings.promptSuggestions = true
})

describe('suggested next prompts', () => {
  it('asks Claude Code for one and keeps the input open after the result until it arrives', async () => {
    const chat = newChat('c1')
    await agent.send(chat, ws, 'Fix the login form', {}, () => {})
    expect(options.promptSuggestions).toBe(true)
    expect(chat.suggestion).toBe('Run the tests')
    expect(chat.status).toBe('idle')
    expect(agent.isRunning(chat.id)).toBe(false)
  })

  it('reads as idle while it waits, and a new message takes over', async () => {
    suggestAfterMs = 60_000
    const chat = newChat('c2')
    const first = agent.send(chat, ws, 'Fix the login form', {}, () => {})
    await vi.waitFor(() => expect(store.chatItems(chat.id).some((x) => x.kind === 'result')).toBe(true))
    await vi.waitFor(() => expect(chat.status).toBe('idle'))
    expect(agent.isRunning(chat.id)).toBe(false)
    suggestAfterMs = 20
    await agent.send(chat, ws, 'Now the signup form', {}, () => {})
    await first
    expect(inputClosedAt).toBeGreaterThan(0)
    expect(chat.suggestion).toBe('Run the tests')
  })

  it('Stop while it waits just lets it go, with no Stopped marker', async () => {
    suggestAfterMs = 60_000
    const chat = newChat('c3')
    const turn = agent.send(chat, ws, 'Fix the login form', {}, () => {})
    await vi.waitFor(() => expect(store.chatItems(chat.id).some((x) => x.kind === 'result')).toBe(true))
    await agent.stop(chat.id)
    await turn
    expect(store.chatItems(chat.id).some((x) => x.kind === 'note' && x.stopped)).toBe(false)
    expect(chat.suggestion).toBeUndefined()
  })

  it("doesn't wait on a session's first turn, or when the setting is off", async () => {
    suggestAfterMs = 60_000
    const fresh = newChat('c4', false)
    await agent.send(fresh, ws, 'Fix the login form', {}, () => {})
    expect(fresh.suggestion).toBeUndefined()
    store.get().settings.promptSuggestions = false
    const off = newChat('c5')
    await agent.send(off, ws, 'Fix the login form', {}, () => {})
    expect(options.promptSuggestions).toBeUndefined()
  })

  it('a new turn clears the last suggestion as it starts', async () => {
    const chat = newChat('c6')
    await agent.send(chat, ws, 'Fix the login form', {}, () => {})
    expect(chat.suggestion).toBe('Run the tests')
    suggestion = 'Commit it'
    const seen: (string | undefined)[] = []
    await agent.send(chat, ws, 'Run the tests', {}, (_id, e) => e.chat && seen.push(e.chat.suggestion))
    expect(seen[0]).toBeUndefined()
    expect(chat.suggestion).toBe('Commit it')
  })
})

describe('promptSuggestion helpers', () => {
  const base = { enabled: true, resumed: true, ok: true, planMode: false, stopping: false, queued: false }
  it('waits only when Claude Code would send one', () => {
    expect(waitsForSuggestion(base)).toBe(true)
    for (const k of ['enabled', 'resumed', 'ok'] as const) expect(waitsForSuggestion({ ...base, [k]: false })).toBe(false)
    for (const k of ['planMode', 'stopping', 'queued', 'tasksRunning'] as const) expect(waitsForSuggestion({ ...base, [k]: true })).toBe(false)
  })
  it('shows only in an empty box while idle', () => {
    expect(shownSuggestion('Run the tests', '', false, true)).toBe('Run the tests')
    expect(shownSuggestion('Run the tests', '  ', false, true)).toBe('Run the tests')
    expect(shownSuggestion('Run the tests', 'R', false, true)).toBe('')
    expect(shownSuggestion('Run the tests', '', true, true)).toBe('')
    expect(shownSuggestion('Run the tests', '', false, false)).toBe('')
    expect(shownSuggestion(undefined, '', false, true)).toBe('')
  })
  it('keeps it to one line', () => {
    expect(cleanSuggestion('  run\n the tests ')).toBe('run the tests')
    expect(cleanSuggestion(42)).toBe('')
  })
})
