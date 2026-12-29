import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Chat, Workspace } from '../src/shared/types'

const home = mkdtempSync(join(tmpdir(), 'choo-steer-'))
vi.mock('electron', () => ({ app: { getPath: () => home } }))
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof import('node:os')>()), homedir: () => home }))
vi.mock('../src/main/git', () => ({ snapshot: async () => null }))

/** Each run of the stand-in CLI: its prompt and session, and whether it was alive when the next began. */
const runs: { prompt: string; sessionId?: string; alive: boolean }[] = []
vi.mock('../src/main/provider', () => ({
  providerAuthHint: () => '',
  runCliProvider: (o: { prompt: string; sessionId?: string; signal: AbortSignal; onSession(id: string): void; put(i: unknown): void }) =>
    new Promise((resolve, reject) => {
      expect(runs.every((r) => !r.alive)).toBe(true)
      const run = { prompt: o.prompt, sessionId: o.sessionId, alive: true }
      runs.push(run)
      o.onSession('agy:conv1')
      const end = () => (run.alive = false)
      if (runs.length > 1) return setTimeout(() => (end(), resolve({ ok: true })), 5)
      // The first run works until it is stopped.
      o.signal.addEventListener('abort', () => setTimeout(() => (end(), reject(new Error('Stopped'))), 5))
    })
}))

const store = await import('../src/main/store')
store.load()
const agent = await import('../src/main/agent')
const ws = { id: 'ws1', repoId: 'r1', path: home, branch: 'main', baseRef: 'origin/main', title: 'Sample', status: 'idle' } as unknown as Workspace

describe('steering a Google chat', () => {
  it('stops the running step, waits for the process to end, and resumes the same conversation with the message', async () => {
    const chat = { id: 'g1', workspaceId: ws.id, title: 'New chat', model: 'neon', status: 'idle', permission: 'full' } as unknown as Chat
    store.get().chats.push(chat)
    let done = false
    const turn = agent.send(chat, ws, 'Check every repo', {}, () => {}, () => (done = true))
    await vi.waitFor(() => expect(runs.length).toBe(1))
    expect(agent.pushMessage(chat, 'Only the plugins, please', [], 'steer', () => {})).toBe(true)
    // Queued messages still wait for the turn to end.
    expect(agent.pushMessage(chat, 'later', [], 'queue', () => {})).toBe(false)
    await turn
    expect(done).toBe(true)
    expect(runs.map((r) => [r.prompt, r.sessionId])).toEqual([
      ['Check every repo', undefined],
      ['Only the plugins, please', 'agy:conv1']
    ])
    const items = store.chatItems(chat.id)
    expect(items.some((i) => i.kind === 'note' && /Stopped Neon's current step/.test(i.text))).toBe(true)
    expect(items.some((i) => i.kind === 'user' && i.text === 'Only the plugins, please' && i.sentWhileRunning === 'steer')).toBe(true)
    expect(items.filter((i) => i.kind === 'error')).toEqual([])
    expect(items.at(-1)).toMatchObject({ kind: 'result', ok: true })
  })
})
