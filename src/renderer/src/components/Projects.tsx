import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { CHAT_MIN, THREADS, threadsWidth } from '@shared/panelWidths'
import { PanelEdge } from './PanelEdge'
import { PaneClose } from './PaneToggle'
import { prMenuItems } from '../prState'
import { keyLabel, mod } from '../keys'
import type { Chat, PrInfo, Repo, RepoGroup, Workspace } from '@shared/types'
import { foldKey, parseAutoUpdate, projectArchived, projectPrs, projectThreads, projectTree, resolvedThreads, routerChat, stripAddon, stripRouted, threadKey, treeWorkspaces, type ThreadNode } from '@shared/projects'
import { useStore, setProjectWorkSort, openGroupOrchestrator, editGroup, setRepoCollapsed, newChatTab, archiveWorkspace, restoreWorkspace, moveWorkspace, resolveThread, renameThread, regenerateThreadName, savePanelWidth, showThread, showView, viewFor, ago, reportError } from '../store'
import { IconArchive, IconBranch, IconCheck, IconCollapse, IconDown, IconExpand, IconPlus, IconPR, IconSearch, IconSort } from '../icons'
import { Menu, type MenuItem } from './Menu'
import { ProjectIcon } from './ProjectIcon'
import { moveId, sortProjectWork, type ProjectWorkSort } from '@shared/sidebarOrder'
import { askToQueue, setQueueDrag } from './ContinueWork'
import { askToAddPr } from './AddPrDialog'

/**
 * Projects (on by default; Settings › Projects): the sidebar tree project › thread › repo › workspace, each
 * workspace shown by its PR once one exists, and the Threads panel beside a project's orchestrator. See docs/prd/projects.md.
 */

export function ProjectsSection() {
  const { groups, sidebarCollapsed } = useStore(
    useShallow((s) => ({ groups: s.groups, sidebarCollapsed: s.settings.sidebarCollapsed }))
  )
  const folded = (key: string) => (sidebarCollapsed ?? []).includes(key)
  const sectionFolded = folded(foldKey.section)
  // Drag a project row onto another to reorder. The same drag can still be dropped on Up next to queue it.
  const [drag, setDrag] = useState<ProjectDrag | null>(null)
  const move = (id: string, target: string, after: boolean) => {
    const before = groups.map((g) => g.id)
    const ids = moveId(before, id, target, after)
    if (ids.join() === before.join()) return
    useStore.getState().set({ groups: ids.map((x) => groups.find((g) => g.id === x)!) })
    void window.api.reorderGroups(ids).catch(reportError)
  }
  return (
    <div className="mb-3">
      <div className="group mb-1 flex items-center px-2 text-[11px] font-medium text-faint">
        <button className="flex flex-1 items-center gap-1 text-left hover:text-fg" onClick={() => setRepoCollapsed(foldKey.section, !sectionFolded)} title={sectionFolded ? 'Show projects' : 'Fold projects'}>
          <IconDown width={12} height={12} className={sectionFolded ? '-rotate-90' : ''} />
          Projects
        </button>
        <button className="rounded p-0.5 hover:bg-hover hover:text-fg" title="New project" onClick={() => editGroup(null)}>
          <IconPlus />
        </button>
      </div>
      {!sectionFolded && groups.length === 0 && (
        <button className="mx-2 w-[calc(100%-16px)] rounded-md border border-dashed border-line px-3 py-2 text-left text-[12px] text-muted hover:border-faint hover:text-fg" onClick={() => editGroup(null)}>
          New project: one goal across one or more repos
        </button>
      )}
      {!sectionFolded &&
        groups.map((g) => (
          <div
            key={g.id}
            data-testid="project-node"
            className={`${drag?.over === g.id && drag.id !== g.id ? (drag.after ? 'shadow-[0_2px_0_var(--color-accent)]' : 'shadow-[0_-2px_0_var(--color-accent)]') : ''} ${drag?.id === g.id ? 'opacity-50' : ''}`}
            onDragOver={(e) => {
              if (!drag) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              const r = e.currentTarget.getBoundingClientRect()
              const after = e.clientY > r.top + Math.min(r.height, 36) / 2
              if (drag.over !== g.id || drag.after !== after) setDrag({ ...drag, over: g.id, after })
            }}
            onDrop={(e) => {
              if (!drag) return
              e.preventDefault()
              if (drag.over) move(drag.id, drag.over, drag.after)
              setDrag(null)
            }}
          >
            <ProjectNode group={g} folded={folded} onDragStart={() => setDrag({ id: g.id, over: null, after: false })} onDragEnd={() => setDrag(null)} />
          </div>
        ))}
    </div>
  )
}

type ProjectDrag = { id: string; over: string | null; after: boolean }

function ProjectNode({ group, folded, onDragStart, onDragEnd }: { group: RepoGroup; folded: (key: string) => boolean; onDragStart?: () => void; onDragEnd?: () => void }) {
  const s = useStore(
    useShallow((st) => ({
      workspaces: st.workspaces,
      chats: st.chats,
      repos: st.repos,
      selectedWs: st.selectedWs,
      activeChat: st.activeChat
    }))
  )
  const [showArchived, setShowArchived] = useState(false)
  const [showResolved, setShowResolved] = useState(false)
  const archived = projectArchived(group, s.workspaces)
  const orch = s.workspaces.find((w) => w.orchestrator && w.groupId === group.id && !w.archived)
  const resolved = orch ? resolvedThreads(s.chats, orch.id) : []
  // The thread on screen stays in the tree even once resolved, so it doesn't vanish while you read it.
  const onScreen = orch && s.selectedWs === orch.id ? s.activeChat[orch.id] : undefined
  const chats = orch ? s.chats.filter((c) => c.workspaceId === orch.id) : []
  const running = chats.some((c) => c.status === 'running')
  const unread = chats.some((c) => c.unread)
  const router = orch ? routerChat(s.chats, orch.id) : undefined
  const active = !!orch && s.selectedWs === orch.id && (s.activeChat[orch.id] ?? router?.id) === router?.id
  const fullTree = projectTree(group, s.repos, s.workspaces, s.chats, orch?.id, { keep: onScreen })
  const count = fullTree.reduce((n, t) => n + t.repos.reduce((m, r) => m + r.workspaces.length, 0), 0)
  // Folded projects show no rows, so they don't look PRs up.
  const prs = useWorkPrs(folded(foldKey.project(group.id)) ? [] : treeWorkspaces(fullTree))
  // Work opened from a PR counts before its lookup lands, so it doesn't flash under "No thread".
  const { prs: prRepos, tree } = projectPrs(fullTree, (w) => !!prs[w.id] || !!w.prNumber)
  const isFolded = folded(foldKey.project(group.id))
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  return (
    <div>
      <div
        className={`group flex h-9 cursor-pointer items-center gap-1.5 rounded-md px-1.5 ${active ? 'bg-raised' : 'hover:bg-hover'}`}
        onClick={() => void openGroupOrchestrator(group.id)}
        title="Open the orchestrator chat. Drag to reorder projects, or onto Up next to queue the project for the next window."
        draggable
        onDragStart={(e) => {
          setQueueDrag(e, { kind: 'project', groupId: group.id })
          onDragStart?.()
        }}
        onDragEnd={() => onDragEnd?.()}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenuAt({ x: e.clientX, y: e.clientY })
        }}
      >
        <button
          className="rounded p-0.5 text-faint hover:text-fg"
          title={isFolded ? 'Unfold' : 'Fold'}
          onClick={(e) => {
            e.stopPropagation()
            setRepoCollapsed(foldKey.project(group.id), !isFolded)
          }}
        >
          <IconDown width={12} height={12} className={isFolded ? '-rotate-90' : ''} />
        </button>
        {running ? <span className="h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-faint border-t-accent" /> : <ProjectIcon group={group} />}
        <span className={`flex-1 truncate ${unread ? 'font-semibold' : 'font-medium'}`}>{group.name}</span>
        {unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />}
        {count > 0 && <span className="text-[11px] text-faint group-hover:hidden">{count}</span>}
        <button
          className="hidden rounded px-1 text-[11px] text-faint group-hover:block hover:text-fg"
          onClick={(e) => {
            e.stopPropagation()
            editGroup(group.id)
          }}
        >
          Edit
        </button>
        {menuAt && (
          <span onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
            <Menu
              anchor={null}
              at={menuAt}
              items={[
                { label: 'Open orchestrator', onClick: () => void openGroupOrchestrator(group.id) },
                { label: 'Edit project…', onClick: () => editGroup(group.id) },
                { label: 'Add pull request…', hint: 'link or yours', onClick: () => askToAddPr(group.id) },
                { kind: 'sep' },
                { label: 'Queue for next window…', hint: 'Up next', onClick: () => askToQueue({ kind: 'project', groupId: group.id }) }
              ]}
              onClose={() => setMenuAt(null)}
            />
          </span>
        )}
      </div>
      {!isFolded && (
        <div>
          {prRepos.length > 0 && <ProjectPrsNode group={group} repos={prRepos} folded={folded} />}
          {tree.map((node) => (
            <ThreadNodeView key={threadKey(node)} group={group} node={node} orchId={orch?.id} folded={folded} />
          ))}
          {resolved.length > 0 && (
            <button className="block py-0.5 pl-7 text-[11px] text-faint hover:text-fg" onClick={() => setShowResolved(!showResolved)} data-testid="resolved-toggle">
              {showResolved ? 'Hide resolved' : `Resolved (${resolved.length})`}
            </button>
          )}
          {showResolved &&
            resolved.map((t) => (
              <div
                key={t.id}
                role="button"
                tabIndex={0}
                className={`group flex h-8 cursor-pointer items-center gap-1.5 rounded-md pr-2 pl-7 ${t.id === onScreen ? 'bg-raised text-fg' : 'text-faint hover:bg-hover hover:text-fg'}`}
                onClick={() => void openGroupOrchestrator(group.id, t.id)}
                onKeyDown={(e) => e.key === 'Enter' && void openGroupOrchestrator(group.id, t.id)}
                title={`Resolved ${t.resolvedBy === 'auto' ? 'on its own once its work was merged, closed or archived' : t.resolvedBy === 'agent' ? 'by Claude' : 'by you'}. Open it to read it; Reopen puts it back in the sidebar.`}
              >
                <IconCheck width={12} height={12} className="shrink-0" />
                <span className="flex-1 truncate">{t.title}</span>
                {t.resolvedAt && <span className="shrink-0 text-[11px] group-hover:hidden">{ago(t.resolvedAt)}</span>}
                <button
                  className="hidden rounded px-1.5 text-[11px] text-muted group-hover:block hover:bg-raised hover:text-fg"
                  onClick={(e) => {
                    e.stopPropagation()
                    void resolveThread(t.id, false)
                  }}
                >
                  Reopen
                </button>
              </div>
            ))}
          {archived.length > 0 && (
            <button className="block py-0.5 pl-7 text-[11px] text-faint hover:text-fg" onClick={() => setShowArchived(!showArchived)}>
              {showArchived ? 'Hide archived' : `Archived (${archived.length})`}
            </button>
          )}
          {showArchived &&
            archived.map((w) => (
              <div key={w.id} className="group flex h-8 items-center gap-2 rounded-md pr-2 pl-7 text-faint hover:bg-hover">
                <IconBranch className="shrink-0" />
                <span className="flex-1 truncate" title={w.branch}>
                  {w.title}
                </span>
                <span className="shrink-0 font-mono text-[11px] group-hover:hidden">{s.repos.find((r) => r.id === w.repoId)?.name}</span>
                <button className="hidden rounded px-1.5 text-[11px] text-muted group-hover:block hover:bg-raised hover:text-fg" onClick={() => void restoreWorkspace(w.id)}>
                  Restore
                </button>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}

/** A project's Pull requests list: PRs in work no thread owns (to review), by repo. Clicking folds it. */
function ProjectPrsNode({ group, repos, folded }: { group: RepoGroup; repos: { repo: Repo; workspaces: Workspace[] }[]; folded: (key: string) => boolean }) {
  const key = foldKey.projectPrs(group.id)
  const isFolded = folded(key)
  const count = repos.reduce((n, r) => n + r.workspaces.length, 0)
  const toggle = () => setRepoCollapsed(key, !isFolded)
  return (
    <div data-testid="project-prs">
      <div
        role="button"
        tabIndex={0}
        className="group flex h-8 cursor-pointer items-center gap-1.5 rounded-md pr-2 pl-5 text-muted hover:bg-hover hover:text-fg"
        onClick={toggle}
        onKeyDown={(e) => e.key === 'Enter' && toggle()}
        title="PRs in this project that no thread started, such as a colleague's PR opened here to review. PRs a thread started stay under that thread."
      >
        <span className="rounded p-0.5 text-faint">
          <IconDown width={11} height={11} className={isFolded ? '-rotate-90' : ''} />
        </span>
        <IconPR width={12} height={12} className="w-3 shrink-0 text-faint" />
        <span className="flex-1 truncate">Pull requests</span>
        <span className="text-[11px] text-faint">{count}</span>
      </div>
      {!isFolded &&
        repos.map(({ repo, workspaces }) => {
          const k = foldKey.projectPrsRepo(group.id, repo.id)
          return <ProjectRepoWork key={repo.id} name={repo.name} workspaces={workspaces} folded={folded(k)} onFold={(f) => setRepoCollapsed(k, f)} />
        })}
    </div>
  )
}

/** A thread and the work it owns, by repo. Clicking the thread opens it; work no thread owns sits under "No thread". */
function ThreadNodeView({ group, node, orchId, folded }: { group: RepoGroup; node: ThreadNode; orchId?: string; folded: (key: string) => boolean }) {
  const { thread, repos } = node
  const { active, naming, sort } = useStore(
    useShallow((s) => ({
      active: !!thread && !!orchId && s.selectedWs === orchId && s.activeChat[orchId] === thread.id,
      naming: !!thread && !!s.namingChats[thread.id],
      sort: s.settings.projectWorkSort ?? 'newest'
    }))
  )
  const tKey = foldKey.projectThread(group.id, threadKey(node))
  const isFolded = folded(tKey)
  const count = repos.reduce((n, r) => n + r.workspaces.length, 0)
  const unread = !!thread?.unread && !active
  const toggle = () => setRepoCollapsed(tKey, !isFolded)
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const [sortAt, setSortAt] = useState<{ x: number; y: number } | null>(null)
  const [editing, setEditing] = useState(false)
  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        draggable={!!thread && !editing}
        onDragStart={(e) => {
          if (!thread) return
          e.dataTransfer.setData('text/plain', thread.id)
          if (orchId) useStore.getState().set({ drag: { kind: 'thread', wsId: orchId, chatId: thread.id } })
          setQueueDrag(e, { kind: 'thread', chatId: thread.id })
        }}
        onDragEnd={() => useStore.getState().set({ drag: null })}
        onContextMenu={(e) => {
          if (!thread) return
          e.preventDefault()
          setMenuAt({ x: e.clientX, y: e.clientY })
        }}
        className={`group flex h-8 cursor-pointer items-center gap-1.5 rounded-md pr-2 pl-5 ${active ? 'bg-raised text-fg' : 'text-muted hover:bg-hover hover:text-fg'}`}
        onClick={(e) => !editing && (thread && orchId && mod(e) ? showThread(orchId, thread.id, 'right') : thread ? void openGroupOrchestrator(group.id, thread.id) : toggle())}
        onKeyDown={(e) => !editing && e.key === 'Enter' && (thread ? void openGroupOrchestrator(group.id, thread.id) : toggle())}
        title={thread ? 'Open this thread' : 'Work no thread owns: started before threads, or its thread was deleted'}
      >
        <button
          className={`rounded p-0.5 text-faint hover:text-fg ${count ? '' : 'invisible'}`}
          title={isFolded ? 'Unfold' : 'Fold'}
          onClick={(e) => {
            e.stopPropagation()
            toggle()
          }}
        >
          <IconDown width={11} height={11} className={isFolded ? '-rotate-90' : ''} />
        </button>
        <span className="w-3 shrink-0 text-center text-faint">#</span>
        {thread && editing ? (
          <ThreadTitle chat={thread} editing onDone={() => setEditing(false)}>
            {null}
          </ThreadTitle>
        ) : (
          <span
            className={`flex-1 truncate ${unread ? 'font-semibold text-fg' : ''} ${thread ? '' : 'italic'} ${thread?.resolved ? 'opacity-60' : ''} ${naming ? 'text-faint' : ''}`}
            onDoubleClick={(e) => {
              if (!thread) return
              e.stopPropagation()
              setEditing(true)
            }}
          >
            {naming ? 'Naming…' : (thread?.title ?? 'No thread')}
          </span>
        )}
        {thread?.resolved && <span className="shrink-0 rounded bg-hover px-1 text-[10px] text-faint group-hover:hidden">Resolved</span>}
        {thread && !editing && (
          <button
            title={thread.resolved ? 'Reopen: put it back in the sidebar' : keyLabel('Resolve: hide it from the sidebar. Find it again under Resolved or with ⌘K.')}
            data-testid="resolve-thread"
            className="hidden shrink-0 rounded p-0.5 text-faint group-hover:block hover:text-fg"
            onClick={(e) => {
              e.stopPropagation()
              void resolveThread(thread.id, !thread.resolved)
            }}
          >
            {thread.resolved ? <span className="px-0.5 text-[11px]">Reopen</span> : <IconCheck width={12} height={12} />}
          </button>
        )}
        {thread?.status === 'running' ? <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-add" /> : unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" />}
        {isFolded ? (
          <span className="text-[11px] text-faint">{count}</span>
        ) : (
          count > 1 && (
            <button
              title={`Sort work: ${WORK_SORTS.find((o) => o.id === sort)?.label}`}
              className={`shrink-0 rounded p-0.5 text-faint hover:text-fg ${sortAt ? 'block' : 'hidden group-hover:block'}`}
              onClick={(e) => {
                e.stopPropagation()
                const r = e.currentTarget.getBoundingClientRect()
                setSortAt({ x: r.left, y: r.bottom + 2 })
              }}
            >
              <IconSort width={11} height={11} />
            </button>
          )
        )}
        {sortAt && (
          <span onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
            <Menu
              anchor={null}
              at={sortAt}
              items={[{ kind: 'label', label: 'Sort by' }, ...WORK_SORTS.map((o): MenuItem => ({ label: o.label, checked: sort === o.id, onClick: () => setProjectWorkSort(o.id) }))]}
              onClose={() => setSortAt(null)}
            />
          </span>
        )}
        {menuAt && thread && (
          <span onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
            <Menu
              anchor={null}
              at={menuAt}
              items={[
                { label: 'Open thread', onClick: () => void openGroupOrchestrator(group.id, thread.id) },
                ...(orchId ? [{ label: 'Open to the side', hint: '⌘-click', onClick: () => showThread(orchId, thread.id, 'right') }] : []),
                ...threadNameItems(thread, () => setEditing(true)),
                { label: 'Add pull request…', hint: 'link or yours', onClick: () => askToAddPr(group.id, thread.id) },
                { kind: 'sep' },
                thread.resolved
                  ? { label: 'Reopen thread', onClick: () => void resolveThread(thread.id, false) }
                  : { label: 'Resolve thread', hint: count ? `${count} open` : undefined, onClick: () => void resolveThread(thread.id, true) },
                { kind: 'sep' },
                { label: 'Queue for next window…', hint: 'Up next', onClick: () => askToQueue({ kind: 'thread', chatId: thread.id }) }
              ]}
              onClose={() => setMenuAt(null)}
            />
          </span>
        )}
      </div>
      {!isFolded &&
        repos.map(({ repo, workspaces }) => {
          const key = foldKey.projectRepo(group.id, threadKey(node), repo.id)
          return <ProjectRepoWork key={repo.id} name={repo.name} workspaces={workspaces} folded={folded(key)} onFold={(f) => setRepoCollapsed(key, f)} />
        })}
    </div>
  )
}

/** PRs looked up for project rows, so folding and re-rendering don't ask GitHub again. */
const prCache = new Map<string, { version: number; branch: string; pr: PrInfo | null }>()
const prInFlight = new Map<string, Promise<PrInfo | null>>()

/** The PR of each workspace, by id, looked up once per PR change. */
function useWorkPrs(workspaces: Workspace[]): Record<string, PrInfo | null> {
  const versions = useStore((s) => s.prVersion)
  const fresh = () => Object.fromEntries(workspaces.map((w) => [w.id, prCache.get(w.id)?.pr ?? null]))
  const [prs, setPrs] = useState(fresh)
  const sig = workspaces.map((w) => `${w.id}:${w.branch}:${versions[w.id] ?? 0}`).join(',')
  useEffect(() => {
    let live = true
    setPrs(fresh())
    for (const w of workspaces) {
      const version = versions[w.id] ?? 0
      const c = prCache.get(w.id)
      if (c && c.version === version && c.branch === w.branch) continue
      // The Pull requests row and the thread rows ask for the same PRs at once; share one lookup.
      const key = `${w.id}:${version}:${w.branch}`
      let req = prInFlight.get(key)
      if (!req) {
        req = window.api.getPr(w.id).then((p) => {
          prCache.set(w.id, { version, branch: w.branch, pr: p })
          return p
        })
        prInFlight.set(key, req)
        void req.finally(() => prInFlight.delete(key)).catch(() => {})
      }
      req.then(
        (p) => live && setPrs((cur) => ({ ...cur, [w.id]: p })),
        () => {}
      )
    }
    return () => {
      live = false
    }
  }, [sig])
  return prs
}

const WORK_SORTS: { id: ProjectWorkSort; label: string }[] = [
  { id: 'newest', label: 'Newest first' },
  { id: 'oldest', label: 'Oldest first' },
  { id: 'pr', label: 'PR number' },
  { id: 'title', label: 'Title' }
]

/** A repo under a project thread and its work, in the order picked with the thread's sort arrow. */
function ProjectRepoWork({ name, workspaces, folded, onFold }: { name: string; workspaces: Workspace[]; folded: boolean; onFold: (folded: boolean) => void }) {
  const sort = useStore((s) => s.settings.projectWorkSort ?? 'newest')
  const prs = useWorkPrs(workspaces)
  return (
    <div>
      <button className="flex h-7 w-full items-center gap-1.5 rounded-md pr-2 pl-10 text-left text-[12px] text-muted hover:bg-hover hover:text-fg" onClick={() => onFold(!folded)}>
        <IconDown width={11} height={11} className={`text-faint ${folded ? '-rotate-90' : ''}`} />
        <span className="flex-1 truncate font-mono">{name}</span>
        {folded && <span className="text-[11px] text-faint">{workspaces.length}</span>}
      </button>
      {!folded && sortProjectWork(workspaces, sort, prs).map((w) => <ProjectWorkRow key={w.id} ws={w} pr={prs[w.id] ?? null} />)}
    </div>
  )
}

/** A work row's dot: amber when asking, pulsing while running, else the PR's state
 *  (grey draft or no PR, green ready for review, purple merged). Approved shows a green check instead. */
function workDot(pr: PrInfo | null, asking: boolean, running: boolean): string {
  if (asking) return 'bg-amber-400'
  if (running) return 'animate-pulse bg-add'
  if (pr?.state === 'MERGED') return 'bg-violet-400'
  if (pr?.state === 'OPEN' && !pr.isDraft) return 'bg-add'
  return 'bg-faint'
}

/** One piece of a project's work: its PR number and title once there is a PR, else the workspace name. */
function ProjectWorkRow({ ws, pr }: { ws: Workspace; pr: PrInfo | null }) {
  const { running, asking, unread, selected } = useStore(
    useShallow((s) => {
      let running = false
      let asking = false
      let unread = false
      for (const c of s.chats) {
        if (c.workspaceId !== ws.id) continue
        if (c.status === 'running') running = true
        if ((s.permissions[c.id]?.length ?? 0) > 0) asking = true
        if (c.unread) unread = true
      }
      return { running, asking, unread, selected: s.selectedWs === ws.id }
    })
  )
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const st = menuAt ? useStore.getState() : null
  // The same actions as a workspace row in the plain repo list.
  const menuItems: MenuItem[] = st
    ? [
        { label: 'Open to the side', hint: '⌘-click', onClick: () => showView(viewFor(ws.id), 'right') },
        { kind: 'sep' },
        { label: 'Reveal in Finder', onClick: () => void window.api.revealInFinder(ws.path) },
        { label: 'Copy branch name', onClick: () => void navigator.clipboard.writeText(ws.branch) },
        { kind: 'sep' },
        { label: 'Queue for next window…', hint: 'Up next', onClick: () => askToQueue({ kind: 'ws', wsId: ws.id }) },
        { kind: 'sep' },
        { label: 'Move to', submenu: moveItems(ws, st.groups, st.workspaces, st.chats) },
        { kind: 'sep' },
        { label: 'Archive workspace', onClick: () => void archiveWorkspace(ws.id) }
      ]
    : []
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => (mod(e) ? showView(viewFor(ws.id), 'right') : useStore.getState().selectWorkspace(ws.id))}
      onKeyDown={(e) => e.key === 'Enter' && useStore.getState().selectWorkspace(ws.id)}
      draggable
      onDragStart={(e) => {
        e.stopPropagation()
        e.dataTransfer.setData('text/plain', ws.id)
        useStore.getState().set({ drag: { kind: 'ws', wsId: ws.id } })
        setQueueDrag(e, { kind: 'ws', wsId: ws.id })
      }}
      onDragEnd={() => useStore.getState().set({ drag: null })}
      onContextMenu={(e) => {
        e.preventDefault()
        setMenuAt({ x: e.clientX, y: e.clientY })
      }}
      title={ws.branch}
      className={`group flex h-8 items-center gap-2 rounded-md pr-2 pl-14 ${selected ? 'bg-raised text-fg' : 'text-muted hover:bg-hover hover:text-fg'}`}
    >
      {!asking && !running && pr?.state === 'OPEN' && !pr.isDraft && pr.reviewDecision === 'APPROVED' ? (
        <IconCheck width={10} height={10} className="-mx-0.5 shrink-0 text-add" aria-label="Approved" />
      ) : (
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${workDot(pr, asking, running)}`} />
      )}
      {pr && <span className="shrink-0 font-mono text-[11.5px] text-sky-400">#{pr.number}</span>}
      <span className={`flex-1 truncate ${unread ? 'font-semibold text-fg' : ''}`}>{pr?.title ?? ws.title}</span>
      {asking ? (
        <span className="shrink-0 rounded bg-accent/20 px-1 text-[10px] text-accent">needs you</span>
      ) : pr ? (
        pr.state !== 'OPEN' && <span className="shrink-0 rounded bg-raised px-1 text-[10px] text-faint">{pr.state.toLowerCase()}</span>
      ) : (
        <span className="shrink-0 rounded bg-raised px-1 text-[10px] text-faint">no PR</span>
      )}
      <button
        className="hidden shrink-0 rounded p-0.5 text-faint group-hover:block hover:bg-raised hover:text-fg"
        title="Archive workspace"
        onClick={(e) => {
          e.stopPropagation()
          void archiveWorkspace(ws.id)
        }}
      >
        <IconArchive width={15} height={15} />
      </button>
      {/* React events bubble out of the portal; keep menu clicks from also selecting the row. */}
      {menuAt && (
        <span onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
          <Menu anchor={null} at={menuAt} items={[...prMenuItems(pr), ...menuItems]} onClose={() => setMenuAt(null)} />
        </span>
      )}
    </div>
  )
}

/**
 * Where a project's work can move: another open thread of its project, No thread (the project's Pull requests
 * row once it has a PR), another project, or out of projects back to its repo.
 */
function moveItems(ws: Workspace, groups: RepoGroup[], workspaces: Workspace[], chats: Chat[]): MenuItem[] {
  const move = (groupId: string | null, threadId: string | null = null) => void moveWorkspace(ws.id, groupId, threadId).catch(reportError)
  const group = groups.find((g) => g.id === ws.orchestratorId)
  const orch = group && workspaces.find((w) => w.orchestrator && w.groupId === group.id && !w.archived)
  const threads = orch ? projectThreads(chats, orch.id, { open: true }) : []
  return [
    ...(group ? [{ kind: 'label' as const, label: group.name }] : []),
    ...threads.map((t): MenuItem => ({ label: `# ${t.title}`, checked: ws.threadId === t.id, onClick: () => move(group!.id, t.id) })),
    ...(group ? [{ label: 'No thread', checked: !ws.threadId, onClick: () => move(group.id) }] : []),
    ...(groups.length > 1 ? [{ kind: 'sep' as const }, { kind: 'label' as const, label: 'Another project' }] : []),
    ...groups.filter((g) => g.id !== group?.id).map((g): MenuItem => ({ label: g.name, onClick: () => move(g.id) })),
    { kind: 'sep' },
    { label: 'Out of projects', hint: 'back to its repo', onClick: () => move(null) }
  ]
}

/**
 * The list of a project's conversations: its orchestrator chat, then threads, newest first. Beside
 * the chat it is dragged wider by its left edge (Settings.threadsWidth); expanded, it fills the pane
 * in place of the chat and picking a thread puts the chat back.
 */
export function ThreadsPanel({ ws, activeId, expanded, onClose }: { ws: Workspace; activeId?: string; expanded?: boolean; onClose: () => void }) {
  const { chats, group, threadsWidthSetting } = useStore(
    useShallow((s) => ({
      chats: s.chats,
      group: s.groups.find((g) => g.id === ws.groupId),
      threadsWidthSetting: s.settings.threadsWidth
    }))
  )
  const router = routerChat(chats, ws.id)
  const [showResolved, setShowResolved] = useState(false)
  const [filter, setFilter] = useState('')
  const threads = projectThreads(chats, ws.id, { open: true })
  const resolved = resolvedThreads(chats, ws.id)
  // The thread on screen stays listed even once resolved.
  const shown = showResolved ? resolved : resolved.filter((c) => c.id === activeId)
  const q = filter.trim().toLowerCase()
  const all: Chat[] = [...(router ? [router] : []), ...threads, ...shown]
  const list = q ? [...all, ...(showResolved ? [] : resolved.filter((c) => c.id !== activeId))].filter((c) => (c.id === router?.id ? 'orchestrator chat' : c.title).toLowerCase().includes(q)) : all
  const asideRef = useRef<HTMLElement>(null)
  // Load each thread's transcript once, for the last-line preview.
  const ids = all.map((c) => c.id).join(',')
  useEffect(() => {
    for (const c of all) {
      if (useStore.getState().items[c.id]) continue
      void window.api.getChatItems(c.id).then((items) => useStore.getState().items[c.id] || useStore.getState().setItems(c.id, items), () => {})
    }
  }, [ids])
  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && useStore.getState().set({ threadsExpanded: false })
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])
  const open = (c: Chat) => {
    useStore.getState().setActiveChat(ws.id, c.id)
    if (expanded) useStore.getState().set({ threadsExpanded: false })
  }
  const paneWidth = () => asideRef.current?.parentElement?.getBoundingClientRect().width ?? window.innerWidth
  return (
    <aside
      ref={asideRef}
      data-testid="threads-panel"
      data-expanded={expanded || undefined}
      className={expanded ? 'flex h-full flex-col bg-bg' : 'relative flex shrink-0 flex-col border-l border-line bg-panel'}
      style={expanded ? undefined : { width: threadsWidth(threadsWidthSetting, Number.POSITIVE_INFINITY), maxWidth: `max(${THREADS.min}px, calc(100% - ${CHAT_MIN}px))` }}
    >
      {!expanded && (
        <PanelEdge
          side="left"
          min={THREADS.min}
          max={() => Math.max(THREADS.min, paneWidth() - CHAT_MIN)}
          hint="drag far right to hide"
          onCommit={(w) => savePanelWidth('threadsWidth', w)}
          onReset={() => savePanelWidth('threadsWidth', THREADS.def)}
          onClose={onClose}
        />
      )}
      <div className={`flex h-11 shrink-0 items-center gap-2 border-b border-line ${expanded ? 'px-5' : 'px-3'}`}>
        <span className="font-medium">Threads</span>
        <span className="text-[12px] text-faint">{threads.length}</span>
        <span className="flex-1" />
        {expanded && (
          <label className="flex w-64 items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-0.5 text-[12px] focus-within:border-accent">
            <IconSearch width={12} height={12} className="shrink-0 text-faint" />
            <input autoFocus value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a thread" aria-label="Find a thread" className="min-w-0 flex-1 bg-transparent outline-none" data-testid="threads-filter" />
          </label>
        )}
        <button className="flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[12px] hover:bg-hover" onClick={() => void newChatTab(ws.id).then(() => expanded && useStore.getState().set({ threadsExpanded: false }))} title="Start a new thread">
          <IconPlus width={12} height={12} /> New
        </button>
        <button
          data-testid="expand-threads"
          className={`shrink-0 rounded p-1 hover:bg-hover hover:text-fg ${expanded ? 'text-fg' : 'text-faint'}`}
          title={expanded ? 'Back to the chat (Esc)' : 'Expand: list threads across the whole pane'}
          onClick={() => useStore.getState().set({ threadsExpanded: !expanded })}
        >
          {expanded ? <IconCollapse width={12} height={12} /> : <IconExpand width={12} height={12} />}
        </button>
        <PaneClose testId="close-threads" onClose={onClose} title="Hide threads" />
      </div>
      <div className="flex-1 overflow-y-auto p-1.5">
        <div className={expanded ? 'mx-auto max-w-3xl py-3' : ''}>
          {list.map((c) => (
            <ThreadRow key={c.id} chat={c} group={group} router={c.id === router?.id} active={c.id === activeId} wide={!!expanded} onClick={() => open(c)} />
          ))}
          {q && list.length === 0 && <div className="px-2.5 py-3 text-[12px] text-faint">No thread matches “{filter.trim()}”.</div>}
          {threads.length === 0 && !resolved.length && <div className="px-2.5 py-3 text-[12px] text-faint">No threads yet. Messages to the orchestrator chat start them, or press New.</div>}
          {resolved.length > 0 && !q && (
            <button className="mt-1 block px-2.5 py-1 text-[12px] text-faint hover:text-fg" onClick={() => setShowResolved(!showResolved)} data-testid="threads-show-resolved">
              {showResolved ? 'Hide resolved' : `Show resolved (${resolved.length})`}
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}

/** A thread's title, or a box to rename it in. Enter or leaving the box saves; Esc cancels. */
function ThreadTitle({ chat, editing, onDone, className, children }: { chat: Chat; editing: boolean; onDone: () => void; className?: string; children: React.ReactNode }) {
  if (!editing) return <>{children}</>
  const save = (v: string) => {
    onDone()
    void renameThread(chat.id, v)
  }
  return (
    <input
      autoFocus
      defaultValue={chat.title}
      maxLength={80}
      aria-label="Thread name"
      data-testid="thread-rename"
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') save(e.currentTarget.value)
        if (e.key === 'Escape') {
          e.preventDefault()
          onDone()
        }
      }}
      onBlur={(e) => save(e.currentTarget.value)}
      className={`min-w-0 flex-1 rounded border border-line bg-bg px-1 text-fg outline-none focus:border-accent ${className ?? ''}`}
    />
  )
}

/** Rename and Regenerate name, for a thread's right-click menu. */
function threadNameItems(chat: Chat, rename: () => void): MenuItem[] {
  return [
    { label: 'Rename…', hint: 'double-click', onClick: rename },
    { label: 'Regenerate name', hint: 'Haiku', onClick: () => void regenerateThreadName(chat.id) }
  ]
}

function ThreadRow({ chat, group, router, active, wide, onClick }: { chat: Chat; group?: RepoGroup; router: boolean; active: boolean; wide: boolean; onClick: () => void }) {
  const items = useStore((s) => s.items[chat.id])
  const naming = useStore((s) => !!s.namingChats[chat.id])
  const [editing, setEditing] = useState(false)
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const last = lastLine(items)
  return (
    <div
      role="button"
      tabIndex={0}
      data-testid="thread-row"
      onClick={() => !editing && onClick()}
      onKeyDown={(e) => !editing && e.key === 'Enter' && onClick()}
      onContextMenu={(e) => {
        if (router) return
        e.preventDefault()
        setMenuAt({ x: e.clientX, y: e.clientY })
      }}
      className={`group mb-0.5 flex w-full cursor-pointer flex-col gap-0.5 rounded-lg text-left ${wide ? 'px-3 py-2.5' : 'px-2.5 py-2'} ${active ? 'bg-raised' : 'hover:bg-hover'} ${chat.resolved ? 'text-muted' : ''}`}
    >
      <span className="flex items-center gap-1.5">
        {router ? <ProjectIcon group={group} size={13} /> : chat.resolved ? <IconCheck width={12} height={12} className="w-3 shrink-0 text-faint" /> : <span className="w-3 shrink-0 text-center text-faint">#</span>}
        <ThreadTitle chat={chat} editing={editing} onDone={() => setEditing(false)}>
          <span
            className={`flex-1 truncate ${chat.unread && !active ? 'font-semibold' : 'font-medium'} ${naming ? 'text-faint' : ''}`}
            onDoubleClick={(e) => {
              if (router) return
              e.stopPropagation()
              setEditing(true)
            }}
          >
            {router ? 'Orchestrator chat' : naming ? 'Naming…' : chat.title}
          </span>
        </ThreadTitle>
        {chat.status === 'running' && <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-add" />}
        {chat.status !== 'running' && chat.unread && !active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" />}
        {wide && !editing && <span className="shrink-0 text-[11px] text-faint group-hover:hidden">{ago(chat.createdAt)}</span>}
        {chat.resolved && !editing && <span className="shrink-0 text-[11px] text-faint group-hover:hidden">Resolved</span>}
        {!router && !editing && (
          <button
            className="hidden shrink-0 rounded px-1.5 text-[11px] text-muted group-hover:block hover:bg-raised hover:text-fg"
            title={chat.resolved ? 'Put it back in the sidebar and this list' : keyLabel('Hide it from the sidebar and this list. It is kept: Show resolved or ⌘K finds it.')}
            onClick={(e) => {
              e.stopPropagation()
              void resolveThread(chat.id, !chat.resolved)
            }}
          >
            {chat.resolved ? 'Reopen' : 'Resolve'}
          </button>
        )}
      </span>
      {last && <span className={`pl-[18px] text-[12px] text-faint ${wide ? 'line-clamp-2' : 'truncate'}`}>{last}</span>}
      {menuAt && (
        <span onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
          <Menu
            anchor={null}
            at={menuAt}
            items={[
              { label: 'Open thread', onClick },
              ...threadNameItems(chat, () => setEditing(true)),
              { kind: 'sep' },
              chat.resolved ? { label: 'Reopen thread', onClick: () => void resolveThread(chat.id, false) } : { label: 'Resolve thread', onClick: () => void resolveThread(chat.id, true) }
            ]}
            onClose={() => setMenuAt(null)}
          />
        </span>
      )}
    </div>
  )
}

/** Under a resolved thread's transcript: it is hidden from the sidebar, and Reopen brings it back. Sending a message reopens it too. */
export function ResolvedBanner({ chat }: { chat: Chat }) {
  if (!chat.thread || !chat.resolved || chat.status === 'running') return null
  const by = chat.resolvedBy === 'auto' ? 'All of its work is merged, closed or archived, so it' : chat.resolvedBy === 'agent' ? 'Claude resolved it. It' : 'It'
  const when = chat.resolvedAt ? ago(chat.resolvedAt) : ''
  return (
    <div className="my-4 flex items-center gap-3 rounded-lg border border-line bg-raised px-3.5 py-3" data-testid="resolved-banner">
      <IconCheck width={16} height={16} className="shrink-0 text-add" />
      <div className="min-w-0 flex-1">
        <div className="font-semibold">Resolved{when === 'now' ? ' just now' : when ? ` ${when} ago` : ''}</div>
        <div className="mt-0.5 text-[12px] text-muted">{by} is hidden from the sidebar and kept under Resolved. Sending a message reopens it.</div>
      </div>
      <button className="rounded-md border border-line px-2.5 py-1 text-[12px] hover:bg-hover" onClick={() => void resolveThread(chat.id, false)}>
        Reopen
      </button>
    </div>
  )
}

function lastLine(items: ReturnType<typeof useStore.getState>['items'][string] | undefined): string {
  if (!items) return ''
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind === 'assistant' && it.text.trim()) return plain(it.text)
    const auto = it.kind === 'user' ? parseAutoUpdate(it.text) : null
    if (auto) return `Update: ${auto.map((d) => d.title).join(', ') || 'workspaces finished'}`
    if (it.kind === 'user' && it.text.trim()) {
      const { addon, text } = stripAddon(it.text)
      return `${addon ?? 'You'}: ${plain(stripRouted(text).text)}`
    }
  }
  return ''
}

/** First line of a message without markdown marks. */
const plain = (t: string) => t.trim().split('\n')[0].replace(/[*_`#>]/g, '')

/** A send_to_thread call in the orchestrator chat: where the message went, with a way to open it. */
export function RouteItem({ input, result, wsId }: { input: unknown; result?: string; wsId: string }) {
  const i = (input ?? {}) as { thread_id?: string; new_thread_title?: string }
  let out: { thread_id?: string; title?: string; created?: boolean } = {}
  try {
    out = result ? JSON.parse(result) : {}
  } catch {
    /* an error message */
  }
  const id = out.thread_id ?? i.thread_id
  const chat = useStore((s) => (id ? s.chats.find((c) => c.id === id) : undefined))
  const title = chat?.title ?? out.title ?? i.new_thread_title ?? 'a thread'
  const failed = result !== undefined && !out.thread_id
  return (
    <div className="my-1.5 inline-flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-1.5 text-[12.5px]">
      <span className={out.created ? 'text-accent' : 'text-faint'}>{out.created ? '+' : '↪'}</span>
      <span className="text-muted">{failed ? 'Could not send to' : result === undefined ? 'Sending to' : out.created ? 'New thread' : 'Sent to'}</span>
      <span className="font-medium"># {title}</span>
      {chat && (
        <button className="text-sky-400 hover:underline" onClick={() => useStore.getState().setActiveChat(wsId, chat.id)}>
          Open thread
        </button>
      )}
    </div>
  )
}
