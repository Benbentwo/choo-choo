import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Chat, Workspace } from '../src/shared/types'
import { cleanSuggestion, resumesWork, shownSuggestion, waitsForSuggestion } from '../src/shared/promptSuggestion'

const home = mkdtempSync(join(tmpdir(), 'choo-suggest-'))
vi.mock('electron', () => ({ app: { getPath: () => home } }))
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof import('node:os')>()), homedir: () => home }))
vi.mock('../src/main/claudeBinary', () => ({ claudeExecutable: () => '/nonexistent/claude', claudeSdkExecutable: () => '/nonexistent/claude', installedClaudeRead: async () => {} }))
vi.mock('../src/main/git', () => ({ snapshot: async () => null }))

/**
 * A stand-in for Claude Code as the real one behaves (checked against Claude Code 2.1.335): the
 * suggestion comes about a second after the result, and only if the input is still open then.
 */
let options: Record<string, unknown> = {}
let inputClosedAt = 0
let suggestAfterMs = 20
let suggestion: string | null = 'Run the tests'
/** Set: an early `0 turns` result comes first, and the real work waits until this resolves. */
let earlyResult: Promise<void> | null = null
/** Set: the turn's last result waits until this resolves, so the work can be seen in progress. */
let workDone: Promise<void> | null = null
/** Like a process held open by a background task: it doesn't exit when the input closes, only when killed. */
let keepAlive = false
vi.mock('@anthropic-ai/claude-agent-sdk', () => ({
  query: ({ prompt, options: o }: { prompt: AsyncIterable<unknown>; options: Record<string, unknown> }) => {
    options = o
    inputClosedAt = 0
    const hold = keepAlive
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
        if (earlyResult) {
          yield { type: 'result', subtype: 'success', is_error: false, num_turns: 0, session_id: 's1' }
          await earlyResult
        }
        yield { type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } }
        if (workDone) await workDone
        yield { type: 'result', subtype: 'success', is_error: false, session_id: 's1' }
        const timer = new Promise<'suggest'>((r) => setTimeout(() => r('suggest'), suggestAfterMs))
        const gone = new Promise<'closed'>((r) => (closed ? r('closed') : (box.wake = () => r('closed'))))
        const first = await Promise.race([timer, gone])
        if (first === 'suggest' && o.promptSuggestions && suggestion) yield { type: 'prompt_suggestion', suggestion, uuid: 'u1', session_id: 's1' }
        if (!closed) await gone
        if (hold) {
          const signal = (o.abortController as AbortController).signal
          await new Promise((r) => (signal.aborted ? r(null) : signal.addEventListener('abort', r)))
          throw new Error('aborted')
        }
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
  earlyResult = null
  workDone = null
  keepAlive = false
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

describe('a result that is not the end of the turn', () => {
  it('Claude working again after an early result makes the turn running, and a message steers in', async () => {
    suggestAfterMs = 60_000
    let release = () => {}
    earlyResult = new Promise<void>((r) => (release = r))
    let finish = () => {}
    workDone = new Promise<void>((r) => (finish = r))
    const chat = newChat('c7')
    const emitted: string[] = []
    const emit = (_id: string, e: { item?: { kind: string; text?: string } }) => e.item?.kind === 'user' && e.item.text && emitted.push(e.item.text)
    const turn = agent.send(chat, ws, 'Rerun the failed checks', {}, emit)
    await vi.waitFor(() => expect(store.chatItems(chat.id).some((x) => x.kind === 'result')).toBe(true))
    expect(chat.status).toBe('idle')
    expect(agent.isRunning(chat.id)).toBe(false)
    release()
    await vi.waitFor(() => expect(agent.isRunning(chat.id)).toBe(true))
    expect(chat.status).toBe('running')
    expect(agent.pushMessage(chat, 'Skip the flaky one', [], 'steer', emit)).toBe(true)
    expect(emitted).toContain('Skip the flaky one')
    suggestAfterMs = 20
    finish()
    await turn
    expect(chat.suggestion).toBe('Run the tests')
  })

  it("a new message doesn't wait forever on a finished turn whose process stays open", async () => {
    const timings = { ...agent.stopTimings }
    Object.assign(agent.stopTimings, { closeMs: 50, killMs: 50 })
    try {
      suggestAfterMs = 60_000
      keepAlive = true
      const chat = newChat('c8')
      const first = agent.send(chat, ws, 'Start the background check', {}, () => {})
      await vi.waitFor(() => expect(store.chatItems(chat.id).some((x) => x.kind === 'result')).toBe(true))
    expect(chat.status).toBe('idle')
      keepAlive = false
      suggestAfterMs = 20
      await agent.send(chat, ws, 'What did it find?', {}, () => {})
      await first
      const items = store.chatItems(chat.id)
      expect(items.some((x) => x.kind === 'user' && x.text === 'What did it find?')).toBe(true)
      expect(items.some((x) => x.kind === 'error' || (x.kind === 'note' && x.stopped))).toBe(false)
    } finally {
      Object.assign(agent.stopTimings, timings)
    }
  })
})

describe('promptSuggestion helpers', () => {
  it('counts only Claude itself working as the turn going on', () => {
    expect(resumesWork({ type: 'assistant' })).toBe(true)
    expect(resumesWork({ type: 'stream_event' })).toBe(true)
    expect(resumesWork({ type: 'assistant', parent_tool_use_id: 't1' })).toBe(false)
    for (const type of ['result', 'prompt_suggestion', 'rate_limit_event', 'system', 'user']) expect(resumesWork({ type })).toBe(false)
  })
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
