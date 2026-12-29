import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'choo-project-edits-'))
/** What the unseen window that hosts background pages was sent. */
const toBackground: unknown[][] = []

vi.mock('electron', () => ({
  app: { getPath: () => home, getVersion: () => '9.9.9', on: () => {} },
  BrowserWindow: class {
    webContents = { send: (...args: unknown[]) => void toBackground.push(args), once: () => {}, on: () => {} }
    on() {}
    isDestroyed() {
      return false
    }
    loadFile() {
      return Promise.resolve()
    }
  },
  dialog: {},
  ipcMain: { handle: () => {}, on: () => {} },
  protocol: { handle: () => {}, registerSchemesAsPrivileged: () => {} }
}))
vi.mock('../src/main/claudeBinary', () => ({ claudeExecutable: () => '/nonexistent/claude', claudeSdkExecutable: () => '/nonexistent/claude', installedClaudeRead: async () => {} }))
mkdirSync(join(home, 'addon'), { recursive: true })
writeFileSync(join(home, 'addon', 'choo-choo.addon.json'), JSON.stringify({ apiVersion: 1, permissions: ['workspaces:read'], background: 'background.html' }))
vi.mock('../src/main/addons', async (orig) => ({
  ...(await orig<typeof import('../src/main/addons')>()),
  listPlugins: async () => [{ id: 'board@acme', version: '1', scope: 'user', enabled: true, installPath: join(home, 'addon') }]
}))

const store = await import('../src/main/store')
const addonHost = await import('../src/main/addonHost')
const { renameChat, saveGroup, setWorkspaceProject } = await import('../src/main/projectEdits')

// Also makes the data folder the store's delayed saves go to.
const s = store.load()
const deps = { changed: () => addonHost.appEvent('state:changed'), reopenThread: vi.fn(), checkThreadResolve: vi.fn() }
const ws = (id: string) => s.workspaces.find((w) => w.id === id)!
const chat = (id: string) => s.chats.find((c) => c.id === id)!
const events = () => toBackground.filter(([channel]) => channel === 'addons:event').map(([, e]) => e)
/** The ping is sent a moment later, so a burst of changes is one event. */
const settle = () => new Promise((r) => setTimeout(r, 400))

Object.assign(s, {
  repos: [{ id: 'r1', name: 'web', path: '/web', defaultBranch: 'main' }, { id: 'r2', name: 'api', path: '/api', defaultBranch: 'main' }],
  groups: [{ id: 'g1', name: 'Launch', repoIds: ['r1'], createdAt: 1 }],
  workspaces: [
    { id: 'orch', repoId: 'r1', name: 'orchestrator', branch: 'main', baseRef: 'main', path: '/web', title: 'Launch', createdAt: 1, orchestrator: true, groupId: 'g1' },
    { id: 'w1', repoId: 'r1', name: 'w1', branch: 'w1', baseRef: 'main', path: '/w1', title: 'w1', createdAt: 1, orchestratorId: 'g1', threadId: 't1' }
  ],
  chats: ['t1', 't2', 'plain'].map((id) => ({ id, workspaceId: id === 'plain' ? 'w1' : 'orch', title: id, model: 'opus', effort: 'high', status: 'idle', createdAt: 1, ...(id === 'plain' ? {} : { thread: true }) }))
})
s.settings.addons = { 'board@acme': { enabled: true, granted: ['workspaces:read'] } }
addonHost.start({ host: {} as never, env: () => ({}), send: () => {}, inspectViews: () => {} })
// The background window opens once the add-on list has loaded.
await settle()

beforeEach(() => void toBackground.splice(0))
afterAll(() => {
  store.flush()
  rmSync(home, { recursive: true, force: true })
})

describe('add-ons hear about moves and renames', () => {
  it('when a workspace moves to another thread, or out of its project', async () => {
    setWorkspaceProject(deps, ws('w1'), 'g1', 't2')
    expect(ws('w1').threadId).toBe('t2')
    expect(deps.checkThreadResolve).toHaveBeenCalledWith('t1')
    await settle()
    expect(events()).toEqual([{ name: 'workspaces' }])
    setWorkspaceProject(deps, ws('w1'), null)
    expect(ws('w1').threadId).toBeUndefined()
    await settle()
    expect(events()).toHaveLength(2)
  })
  it('when a thread is renamed, but not for a chat or a name that stayed the same', async () => {
    renameChat(deps, chat('t1'), '  Onboarding   flow ')
    expect(chat('t1').title).toBe('Onboarding flow')
    await settle()
    expect(events()).toEqual([{ name: 'workspaces' }])
    renameChat(deps, chat('t1'), 'Onboarding flow')
    renameChat(deps, chat('t1'), '   ')
    renameChat(deps, chat('plain'), 'Second look')
    expect(chat('plain').title).toBe('Second look')
    await settle()
    expect(events()).toHaveLength(1)
  })
  it('when a project is added or its repositories change', async () => {
    const g = saveGroup(deps, { name: 'Docs refresh', repoIds: ['r1'] })
    await settle()
    expect(events()).toEqual([{ name: 'workspaces' }])
    saveGroup(deps, { id: g.id, name: 'Docs refresh', repoIds: ['r1', 'r2'] })
    expect(g.repoIds).toEqual(['r1', 'r2'])
    await settle()
    expect(events()).toHaveLength(2)
  })
  it('keeps a project\'s extra folders as absolute paths, without duplicates', () => {
    const abs = join(tmpdir(), 'shared-plugins')
    const g = saveGroup(deps, { name: 'Folders', repoIds: ['r1'], folders: [abs, `${abs}/`, 'relative/path', 7] })
    expect(g.folders).toEqual([abs])
    saveGroup(deps, { id: g.id, name: 'Folders', repoIds: ['r1'], folders: [] })
    expect(g.folders).toBeUndefined()
  })
  it('when a project is renamed', async () => {
    saveGroup(deps, { id: 'g1', name: 'Launch v2', repoIds: ['r1'] })
    expect(s.groups![0].name).toBe('Launch v2')
    expect(ws('orch').title).toBe('Launch v2')
    await settle()
    expect(events()).toEqual([{ name: 'workspaces' }])
  })
})
