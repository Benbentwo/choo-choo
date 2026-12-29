import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Chat, ChatItem, Repo, Workspace, WorkspaceSource } from '../src/shared/types'
import {
  archiveKeepsFolder,
  deletesBranch,
  inPlaceRefusal,
  inPlaceSourceError,
  newWorkspaceInPlace,
  renamesBranch,
  revertsFiles,
  runsSetup,
  showsPrUi,
  snapshotsTurns
} from '../src/shared/workspaceMode'

const home = mkdtempSync(join(tmpdir(), 'choo-inplace-'))
vi.mock('electron', () => ({ app: { getPath: () => home } }))
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof import('node:os')>()), homedir: () => home }))
vi.mock('../src/main/claudeBinary', () => ({ claudeExecutable: () => '/nonexistent/claude', claudeSdkExecutable: () => '/nonexistent/claude' }))
const restore = vi.fn(async () => {})
vi.mock('../src/main/git', async (orig) => ({ ...(await orig<typeof import('../src/main/git')>()), restore: (...a: unknown[]) => restore(...(a as [])) }))

const worktreeWs = { inPlace: undefined, orchestrator: undefined } as Pick<Workspace, 'inPlace' | 'orchestrator'>
const inPlaceWs = { inPlace: true } as Pick<Workspace, 'inPlace' | 'orchestrator'>

describe('in-place workspaces: flags off leaves the worktree path untouched', () => {
  it('never picks in place unless both the Experimental switch and the repo setting say so', () => {
    expect(newWorkspaceInPlace({}, {})).toBe(false)
    expect(newWorkspaceInPlace({ experimentalInPlace: false }, { workspaceMode: 'in-place' })).toBe(false)
    expect(newWorkspaceInPlace({}, { workspaceMode: 'in-place' })).toBe(false)
    expect(newWorkspaceInPlace({ experimentalInPlace: true }, {})).toBe(false)
    expect(newWorkspaceInPlace({ experimentalInPlace: true }, { workspaceMode: 'worktree' })).toBe(false)
    expect(newWorkspaceInPlace({ experimentalInPlace: true }, { workspaceMode: 'in-place' })).toBe(true)
  })

  it('gives a worktree workspace every behavior it had before', () => {
    expect(runsSetup(worktreeWs)).toBe(true)
    expect(snapshotsTurns(worktreeWs)).toBe(true)
    expect(revertsFiles(worktreeWs)).toBe(true)
    expect(renamesBranch(worktreeWs)).toBe(true)
    expect(deletesBranch(worktreeWs)).toBe(true)
    expect(archiveKeepsFolder(worktreeWs)).toBe(false)
    expect(archiveKeepsFolder({ orchestrator: true })).toBe(true)
    for (const repo of [undefined, { githubOwner: '' }, { githubOwner: 'someone' }] as (Pick<Repo, 'githubOwner'> | undefined)[])
      expect(showsPrUi(worktreeWs, repo)).toBe(true)
    expect(inPlaceRefusal(worktreeWs, 'Stacking PRs')).toBeNull()
  })

  it('turns off the git-touching steps for an in-place workspace', () => {
    expect(runsSetup(inPlaceWs)).toBe(false)
    expect(snapshotsTurns(inPlaceWs)).toBe(false)
    expect(revertsFiles(inPlaceWs)).toBe(false)
    expect(renamesBranch(inPlaceWs)).toBe(false)
    expect(deletesBranch(inPlaceWs)).toBe(false)
    expect(archiveKeepsFolder(inPlaceWs)).toBe(true)
    expect(showsPrUi(inPlaceWs, { githubOwner: '' })).toBe(false)
    expect(showsPrUi(inPlaceWs, undefined)).toBe(false)
    expect(showsPrUi(inPlaceWs, { githubOwner: 'someone' })).toBe(true)
    expect(inPlaceRefusal(inPlaceWs, 'Stacking PRs')).toMatch(/Stacking PRs isn't available/)
  })

  it('refuses PR and branch sources in place, and allows the rest', () => {
    expect(inPlaceSourceError({ kind: 'pr', number: 3 })).toMatch(/works in place/)
    expect(inPlaceSourceError({ kind: 'branch', name: 'feature' })).toMatch(/works in place/)
    for (const src of [undefined, { kind: 'issue', number: 1 }, { kind: 'slack', url: 'https://example.com' }] as (WorkspaceSource | undefined)[])
      expect(inPlaceSourceError(src)).toBeNull()
  })
})

describe('in-place workspaces against git', () => {
  beforeEach(() => restore.mockClear())

  async function repo() {
    const g = await import('../src/main/git')
    const dir = mkdtempSync(join(tmpdir(), 'choo-inplace-repo-'))
    await g.git(dir, ['init', '-q', '-b', 'main'])
    await g.git(dir, ['config', 'user.email', 't@t'])
    await g.git(dir, ['config', 'user.name', 'T'])
    writeFileSync(join(dir, 'a.txt'), 'one\n')
    await g.git(dir, ['add', '.'])
    await g.git(dir, ['commit', '-qm', 'init'])
    return { g, dir }
  }

  async function revertSetup(ws: Workspace) {
    const store = await import('../src/main/store')
    const agent = await import('../src/main/agent')
    const s = store.load()
    const chat = { id: `chat-${ws.id}`, workspaceId: ws.id, title: 't', status: 'idle', createdAt: 0 } as unknown as Chat
    s.workspaces.push(ws)
    s.chats.push(chat)
    const item: ChatItem = { id: `u-${ws.id}`, kind: 'user', text: 'do it', ts: 1, checkpoint: { head: 'HEAD', tree: 'HEAD' } } as ChatItem
    store.upsertItem(chat.id, item)
    return { agent, chat, item }
  }

  it('revert never restores files in place, even when the message carries a checkpoint', async () => {
    const { dir } = await repo()
    writeFileSync(join(dir, 'untracked.txt'), 'mine\n')
    const ws = { id: 'ip', repoId: 'r', name: 'x', branch: 'main', baseRef: 'main', path: dir, title: 'x', createdAt: 0, inPlace: true } as Workspace
    const { agent, chat, item } = await revertSetup(ws)
    await agent.revert(chat, ws, item.id)
    expect(restore).not.toHaveBeenCalled()
    expect(existsSync(join(dir, 'untracked.txt'))).toBe(true)
  })

  it('revert still restores files in a worktree workspace', async () => {
    const { dir } = await repo()
    const ws = { id: 'wt', repoId: 'r', name: 'y', branch: 'main', baseRef: 'main', path: dir, title: 'y', createdAt: 0 } as Workspace
    const { agent, chat, item } = await revertSetup(ws)
    await agent.revert(chat, ws, item.id)
    expect(restore).toHaveBeenCalledTimes(1)
  })

  it('never deletes the branch of an in-place workspace, though it would for a worktree', async () => {
    const { g, dir } = await repo()
    await g.git(dir, ['branch', 'done'])
    const archive = await import('../src/main/archive')
    const base = { id: 'b', repoId: 'r', name: 'z', branch: 'done', baseRef: 'main', path: dir, title: 'z', createdAt: 0 } as Workspace
    expect(await archive.deleteBranchIfDone(dir, { ...base, inPlace: true })).toBe(false)
    expect(await g.localBranchExists(dir, 'done')).toBe(true)
    expect(await archive.deleteBranchIfDone(dir, base)).toBe(true)
    expect(await g.localBranchExists(dir, 'done')).toBe(false)
  })
})
