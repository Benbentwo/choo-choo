import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chat, RepoGroup, Workspace } from '../src/shared/types'
import { openThreads } from '../src/shared/projects'
import * as L from '../src/shared/layout'

vi.stubGlobal('window', { api: { saveSettings: () => Promise.resolve() } })
const { useStore, applyLayout, dropOnLeaf, focusLeaf, showThread, showView, splitPane } = await import('../src/renderer/src/store')

const ws = (id: string, extra: Partial<Workspace> = {}): Workspace => ({ id, repoId: 'api', name: id, branch: id, baseRef: 'main', path: `/w/${id}`, title: id, createdAt: 1, ...extra })
const chat = (id: string, extra: Partial<Chat> = {}): Chat => ({ id, workspaceId: 'orch', title: id, model: 'opus', effort: 'high', status: 'idle', createdAt: 1, ...extra })
const group: RepoGroup = { id: 'g', name: 'Launch', repoIds: ['api'], createdAt: 1 }
const workspaces = [ws('orch', { orchestrator: true, groupId: 'g' })]
const chats = [chat('router'), chat('t1', { thread: true, createdAt: 1 }), chat('t2', { thread: true, createdAt: 2 }), chat('done', { thread: true, resolved: true })]
const page: L.PaneView = { kind: 'addon', key: 'board@m', viewId: 'board' }

const layout = () => useStore.getState().layout!
const kinds = () => L.leaves(layout()).map((l) => (l.view.kind === 'workspace' ? l.view.wsId : l.view.kind))
/** The chat the project's pane really shows, not just the derived activeChat. */
const shown = () => {
  const v = L.leafOfWorkspace(layout(), 'orch')!.view as Extract<L.PaneView, { kind: 'workspace' }>
  return (L.findNode(v.inner, v.focusGroup) as L.Group).active
}

describe('a project thread beside an add-on page', () => {
  beforeEach(() => {
    applyLayout(null)
    useStore.getState().set({ groups: [group], workspaces, chats, activeChat: {}, threadsExpanded: true })
    showView(page)
  })

  it('lists open threads with the workspace that shows them', () => {
    expect(openThreads({ groups: [group], workspaces, chats }).map((t) => [t.thread.id, t.project.id, t.orchId])).toEqual([
      ['t2', 'g', 'orch'],
      ['t1', 'g', 'orch']
    ])
    expect(openThreads({ groups: [group], workspaces: [{ ...workspaces[0], archived: true }], chats })).toEqual([])
  })

  it('fills the empty pane made by Split right', () => {
    splitPane('right')
    showThread('orch', 't1')
    expect(kinds()).toEqual(['addon', 'orch'])
    expect(shown()).toBe('t1')
    expect(useStore.getState().threadsExpanded).toBe(false)
  })

  it('opens to the side, and switches the pane when the project is already open', () => {
    showThread('orch', 't1', 'right')
    expect(kinds()).toEqual(['addon', 'orch'])
    focusLeaf(L.leaves(layout())[0].id)
    showThread('orch', 't2', 'right')
    expect(kinds()).toEqual(['addon', 'orch'])
    expect(shown()).toBe('t2')
    expect(useStore.getState().selectedWs).toBe('orch')
  })

  it('opens where it is dropped, and a drop on its own pane switches the thread', () => {
    dropOnLeaf({ kind: 'thread', wsId: 'orch', chatId: 't1' }, L.leaves(layout())[0].id, 'left')
    expect(kinds()).toEqual(['orch', 'addon'])
    expect(shown()).toBe('t1')
    dropOnLeaf({ kind: 'thread', wsId: 'orch', chatId: 't2' }, L.leaves(layout())[0].id)
    expect(kinds()).toEqual(['orch', 'addon'])
    expect(shown()).toBe('t2')
  })
})
