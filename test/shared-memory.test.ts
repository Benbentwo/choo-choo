import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Chat, Repo, Workspace } from '../src/shared/types'
import { hasLiveSession, sharedMemoryPrefix, usesSharedMemory } from '../src/shared/sharedMemory'

const home = mkdtempSync(join(tmpdir(), 'choo-sharedmem-'))
vi.mock('electron', () => ({ app: { getPath: () => home } }))
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof import('node:os')>()), homedir: () => home }))
vi.mock('../src/main/claudeBinary', () => ({ claudeExecutable: () => '/nonexistent/claude', claudeSdkExecutable: () => '/nonexistent/claude' }))
vi.mock('../src/main/git', () => ({ snapshot: async () => null }))
const runs: { prompt: string; additionalDirectories?: string[] }[] = []
vi.mock('../src/main/provider', () => ({
  providerAuthHint: () => '',
  runCliProvider: async (o: { prompt: string; additionalDirectories?: string[]; onSession: (id: string) => void }) => {
    runs.push({ prompt: o.prompt, additionalDirectories: o.additionalDirectories })
    o.onSession('thread-1')
    return { ok: true, durationMs: 1 }
  }
}))

describe('shared memory decisions', () => {
  it('is off unless turned on, and never for orchestrator chats', () => {
    expect(usesSharedMemory({}, {})).toBe(false)
    expect(usesSharedMemory({ experimentalSharedMemory: false }, {})).toBe(false)
    expect(usesSharedMemory({ experimentalSharedMemory: true }, { orchestrator: true })).toBe(false)
    expect(usesSharedMemory({ experimentalSharedMemory: true }, {})).toBe(true)
  })

  it('sends the memory to a new session and again only when it changes', () => {
    const first = sharedMemoryPrefix({ memory: '- uses tabs', path: '/m/repo.md', newSession: true })
    expect(first.prefix).toContain('- uses tabs')
    expect(first.prefix).toContain('edit /m/repo.md')
    expect(sharedMemoryPrefix({ memory: '- uses tabs', path: '/m/repo.md', lastHash: first.hash, newSession: false }).prefix).toBeUndefined()
    expect(sharedMemoryPrefix({ memory: '- uses spaces', path: '/m/repo.md', lastHash: first.hash, newSession: false }).prefix).toContain('- uses spaces')
  })

  it('keeps the Claude rule for a live session exactly as before', () => {
    for (const resume of [undefined, 's1'])
      for (const forkAt of [undefined, null, 'u1'] as (string | null | undefined)[]) {
        const before = !(!resume || forkAt)
        // forkAt null always comes with no resume (agent.ts), so the old rule never saw resume + null.
        if (forkAt === null && resume) continue
        expect(hasLiveSession({ claude: true, resume, forkAt })).toBe(before)
      }
    expect(hasLiveSession({ claude: false, cliSessionId: 't1' })).toBe(true)
    expect(hasLiveSession({ claude: false })).toBe(false)
    expect(hasLiveSession({ claude: false, cliSessionId: 't1', forkAt: null })).toBe(false)
  })
})

describe('shared memory in a Codex turn', () => {
  beforeEach(() => (runs.length = 0))

  async function setup(on: boolean) {
    const store = await import('../src/main/store')
    const s = store.load()
    const id = `${on}-${Math.random().toString(36).slice(2)}`
    const repo: Repo = { id: `r-${id}`, name: `demo-${id}`, path: home, defaultBranch: 'main' }
    const ws = { id: `w-${id}`, repoId: repo.id, name: 'paris', branch: 'b', baseRef: 'main', path: home, title: 'paris', createdAt: 0 } as Workspace
    const chat = { id: `c-${id}`, workspaceId: ws.id, title: 'New chat', model: 'codex', effort: 'medium', permission: 'default', status: 'idle', createdAt: 0 } as unknown as Chat
    s.repos.push(repo)
    s.workspaces.push(ws)
    s.chats.push(chat)
    s.settings.experimentalSharedMemory = on
    // What Claude's orchestrator saved for this repo before other providers existed.
    mkdirSync(join(home, 'choo-choo', 'memory'), { recursive: true })
    writeFileSync(join(home, 'choo-choo', 'memory', `${repo.name}.md`), '- Ship on Fridays\n')
    return { agent: await import('../src/main/agent'), chat, ws }
  }

  it('changes nothing with the switch off', async () => {
    const { agent, chat, ws } = await setup(false)
    await agent.send(chat, ws, 'hello', {}, () => {})
    expect(runs[0].prompt).toBe('hello')
    expect(runs[0].additionalDirectories).toBeUndefined()
  })

  it("gives Codex the memory Claude saved, once per session, and lets it edit the file", async () => {
    const { agent, chat, ws } = await setup(true)
    await agent.send(chat, ws, 'hello', {}, () => {})
    expect(runs[0].prompt).toContain('- Ship on Fridays')
    expect(runs[0].prompt.endsWith('hello')).toBe(true)
    expect(runs[0].additionalDirectories).toEqual([join(home, 'choo-choo', 'memory')])
    await agent.send(chat, ws, 'again', {}, () => {})
    expect(runs[1].prompt).toBe('again')
  })
})
