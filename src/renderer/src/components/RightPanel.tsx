import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { showsPrUi } from '@shared/workspaceMode'
import { useShallow } from 'zustand/react/shallow'
import { TitleBarSpacer } from './TitleBarSpacer'
import { createPortal } from 'react-dom'
import { isClaudeModel } from '@shared/models'
import type { CheckRun, FileChange, PrComment, PrInfo, Workspace } from '@shared/types'
import { canUpdateBranch, fixChecksPrompt, nextPrAction, resolveConflictsPrompt, summarizeChecks } from '@shared/prStatus'
import { feedbackWhere, freshFeedback, loginKey, readableBody, withoutIgnored } from '@shared/prComments'
import { CommentBody } from './DraftComment'
import { isTheirs, type PrReviewInfo } from '@shared/prReview'
import { useStore, reportError, openDoc, destOf, commentCounts, queuePrComments, savePanelWidth, toggleRightExpanded, type RightTab } from '../store'
import { CHAT_MIN, RIGHT, rightMax, rightWidth, sidebarWidth } from '@shared/panelWidths'
import { PanelEdge } from './PanelEdge'
import { PaneClose, closeRightPane } from './PaneToggle'
import { useFollowPrHead, usePrReview, useWorkspaceMode, type WsMode } from '../prReview'
import { IconCollapse, IconComment, IconDown, IconEye, IconExpand, IconPR, IconRight, IconSearch } from '../icons'
import { changeTree, type ChangeNode } from '../changeTree'
import { keyLabel } from '../keys'
import { BottomPanel } from './BottomPanel'
import { ArtifactsTab, ChecksTab, FilesTab, ReviewTab } from './RightTabs'
import { fmt } from './Stats'
import { MergedActions } from './Reflect'
import { UsageGraphs } from './UsageGraphs'
import { AddonActions, AddonFrame, addonTabId, addonViews } from './Addons'
import { StackTab } from './Stack'
import { PrSyncBanner } from './ReviewFollowUp'
import { PrDescriptionDialog } from './PrDescription'
import { SinceReviewToggle } from './SinceReview'
import { useSinceReview, useViewed } from '../sinceReview'
import { prBaseFor, targetBranch } from '@shared/stack'
import * as L from '@shared/layout'

type TabDef = { id: RightTab; label: string; stack?: boolean }
/** The tabs that matter for what you're doing; the rest wait under More. */
const TABS: Record<WsMode, TabDef[]> = {
  build: [
    { id: 'changes', label: 'Changes' },
    { id: 'checks', label: 'Checks' },
    { id: 'review', label: 'Review' },
    { id: 'stack', label: 'Stack', stack: true }
  ],
  review: [
    { id: 'review', label: 'Review' },
    { id: 'changes', label: 'Files' },
    { id: 'checks', label: 'Checks' },
    { id: 'stack', label: 'Stack', stack: true }
  ]
}
const MORE: TabDef[] = [
  { id: 'files', label: 'All files' },
  { id: 'artifacts', label: 'Artifacts' },
  { id: 'graphs', label: 'Usage' }
]

export function RightPanel({ ws }: { ws: Workspace }) {
  const { stats, addons, rightTab, split, reviewCount, bottomOpen, repoName, prUi } = useStore(
    useShallow((s) => ({
      stats: s.stats[ws.id],
      addons: s.addons,
      rightTab: s.rightTab,
      split: !!s.layout && L.leaves(s.layout).length > 1,
      reviewCount: (s.codeComments[ws.id] ?? []).length,
      bottomOpen: s.bottomOpen,
      repoName: s.repos.find((r) => r.id === ws.repoId)?.name,
      prUi: showsPrUi(ws, s.repos.find((r) => r.id === ws.repoId))
    }))
  )
  const [changes, setChanges] = useState<FileChange[]>([])
  const [filter, setFilter] = useState('')
  const [searching, setSearching] = useState(false)
  const addonTabs = addonViews(addons, 'workspace')
  const addonTab = addonTabs.find((t) => addonTabId(t.addon, t.view) === rightTab)
  const { mode } = useWorkspaceMode(ws)
  const [more, setMore] = useState<{ top: number; left: number } | null>(null)
  const extra = MORE.find((t) => t.id === rightTab)
  const tabs = [...TABS[mode].filter((t) => !t.stack || ws.stack), ...(extra ? [extra] : [])]
  // The More menu closes on a click elsewhere or Escape.
  useEffect(() => {
    if (!more) return
    const off = (e: MouseEvent) => !(e.target as Element).closest?.('[data-more]') && setMore(null)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMore(null)
    window.addEventListener('mousedown', off)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', off)
      window.removeEventListener('keydown', esc)
    }
  }, [!!more])

  // Reviewing: take the PR author's new commits as they're pushed, and move draft comments with them.
  useFollowPrHead(ws)

  // The add-on behind the open tab was turned off: fall back to Changes.
  useEffect(() => {
    if (rightTab.startsWith('addon:') && !addonTab) useStore.getState().set({ rightTab: 'changes' })
    if (rightTab === 'stack' && !ws.stack) useStore.getState().set({ rightTab: 'changes' })
  }, [rightTab, !!addonTab, !!ws.stack])

  // Reviewing opens on the Review tab. Building keeps the tab you were on unless this mode doesn't show it.
  useEffect(() => {
    const cur = useStore.getState().rightTab
    if (mode === 'review') useStore.getState().set({ rightTab: 'review' })
    else if (!TABS.build.some((t) => t.id === cur) && !cur.startsWith('addon:') && !MORE.some((t) => t.id === cur)) useStore.getState().set({ rightTab: 'changes' })
  }, [ws.id, mode])

  useEffect(() => {
    void window.api.getChanges(ws.id).then(setChanges, () => setChanges([]))
  }, [ws.id, stats])

  return (
    <RightAside>
      {/* Clipped sideways: a long PR button on a narrow panel must not draw over the chat header. */}
      <div className="drag flex h-11 shrink-0 items-center justify-end gap-2 overflow-x-clip border-b border-line px-3">
        <TitleBarSpacer />
        {split && (
          <span className="mr-auto flex min-w-0 items-center gap-1.5 text-[12.5px]" title="The right panel follows the focused pane">
            <span className="shrink-0 text-muted">{repoName} /</span>
            <span className="truncate font-semibold">{ws.orchestrator ? 'Orchestrator' : ws.title}</span>
          </span>
        )}
        {!ws.orchestrator && <AddonActions place="workspace-header" repoId={ws.repoId} workspaceId={ws.id} className="rounded-md border border-line p-[7px] text-muted hover:bg-hover" />}
        <ExpandButton />
        {prUi && <PrButton ws={ws} hasChanges={changes.length > 0} />}
        {prUi && <MergedActions ws={ws} />}
        <PaneClose testId="close-right" onClose={() => closeRightPane(ws)} title={keyLabel('Hide details (⌘⌥B)')} />
      </div>

      <div className={`flex min-h-0 flex-col ${bottomOpen ? 'flex-[1_1_50%]' : 'flex-1'}`}>
        <div className="flex h-10 shrink-0 items-center gap-1 overflow-x-auto px-2 whitespace-nowrap [scrollbar-width:none]">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => useStore.getState().set({ rightTab: t.id })}
              className={`rounded-md px-2.5 py-1 ${rightTab === t.id ? 'bg-raised text-fg' : 'text-muted hover:text-fg'}`}
            >
              {t.label}
              {t.id === 'review' && reviewCount > 0 && <span className="ml-1.5 text-faint">{reviewCount}</span>}
              {t.id === 'changes' && changes.length > 0 && <span className="ml-1.5 text-faint">{changes.length}</span>}
            </button>
          ))}
          {addonTabs.map(({ addon, view }) => {
            const id = addonTabId(addon, view)
            return (
              <button key={id} title={`From the ${addon.name} add-on`} onClick={() => useStore.getState().set({ rightTab: id })} className={`rounded-md px-2.5 py-1 ${rightTab === id ? 'bg-raised text-fg' : 'text-muted hover:text-fg'}`}>
                {view.title}
              </button>
            )
          })}
          <button
            data-more
            className={`flex items-center gap-1 rounded-md px-2 py-1 ${more ? 'text-fg' : 'text-faint hover:text-fg'}`}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setMore(more ? null : { top: r.bottom + 4, left: r.left })
            }}
          >
            More <IconDown width={11} height={11} />
          </button>
          {/* Portaled: the tab row scrolls sideways, which would clip a menu inside it. */}
          {more &&
            createPortal(
              <div
                className="no-drag fixed z-50 w-40 rounded-lg border border-line bg-raised p-1 shadow-xl"
                style={{ top: more.top, left: Math.min(more.left, window.innerWidth - 168) }}
                onMouseLeave={() => setMore(null)}
                data-more
              >
                {MORE.map((t) => (
                  <MenuBtn key={t.id} label={t.label} onClick={() => { setMore(null); useStore.getState().set({ rightTab: t.id }) }} />
                ))}
              </div>,
              document.body
            )}
          <div className="flex-1" />
          <button className="rounded p-1 text-faint hover:text-fg" onClick={() => { setSearching(!searching); setFilter('') }} title="Filter files">
            <IconSearch />
          </button>
        </div>
        {searching && (
          <input
            autoFocus
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && (setSearching(false), setFilter(''))}
            placeholder="Filter files"
            className="mx-3 mb-2 rounded-md border border-line bg-bg px-2 py-1 outline-none focus:border-faint"
          />
        )}
        <PrSyncBanner ws={ws} />
        {addonTab && (
          <div className="flex min-h-0 flex-1">
            <AddonFrame addon={addonTab.addon} view={addonTab.view} repoId={ws.repoId} workspaceId={ws.id} />
          </div>
        )}
        <div className={`min-h-0 flex-1 overflow-y-auto ${addonTab ? 'hidden' : ''}`}>
          {rightTab === 'stack' && <StackTab ws={ws} />}
          {rightTab === 'changes' && <ChangesList ws={ws} changes={filter ? changes.filter((c) => c.path.toLowerCase().includes(filter.toLowerCase())) : changes} />}
          {rightTab === 'files' && <FilesTab ws={ws} filter={filter} />}
          {rightTab === 'artifacts' && <ArtifactsTab ws={ws} />}
          {rightTab === 'checks' && <ChecksTab ws={ws} />}
          {rightTab === 'graphs' && <GraphsTab ws={ws} />}
          {rightTab === 'review' && <ReviewTab ws={ws} />}
        </div>
      </div>

      <BottomPanel ws={ws} />
    </RightAside>
  )
}

const STATUS_COLOR: Record<FileChange['status'], string> = {
  A: 'text-add',
  U: 'text-add',
  M: 'text-yellow-400',
  R: 'text-sky-400',
  D: 'text-del'
}

type ChangesView = 'tree' | 'flat'

function ChangesList({ ws, changes: all }: { ws: Workspace; changes: FileChange[] }) {
  const { codeComments, openDocItem } = useStore(useShallow((s) => ({ codeComments: s.codeComments[ws.id], openDocItem: s.openDoc[ws.id] })))
  const since = useSinceReview(ws)
  const viewed = useViewed(ws)
  const changes: FileChange[] = since.on && since.data ? since.data.files : all
  const toggle = <SinceReviewToggle ws={ws} className="border-b border-line px-4 py-2" />
  const add = changes.reduce((n, c) => n + c.additions, 0)
  const del = changes.reduce((n, c) => n + c.deletions, 0)
  const [view, setView] = useChangesView()
  // Comments on each file, as a GitHub PR's file list shows them: your drafts and the PR's open threads.
  const review = usePrReview(ws)
  const counts = commentCounts(codeComments ?? [], review?.pr.state === 'OPEN' ? [...review.info.feedback, ...(review.info.pending ?? [])] : [])
  // Folders the person closed; every folder starts open.
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const row = (c: FileChange, label: string, indent: number) => {
    const slash = label.lastIndexOf('/')
    const open = openDocItem?.kind === 'diff' && openDocItem?.path === c.path
    return (
      <button
        key={c.path}
        onClick={() => openDoc(ws.id, { kind: 'diff', path: c.path })}
        className={`flex w-full items-center gap-2 py-1.5 pr-4 text-left ${open ? 'bg-raised' : 'hover:bg-hover'}`}
        style={{ paddingLeft: indent }}
        title={c.path}
      >
        <span className="min-w-0 flex-1 truncate">
          {slash >= 0 && <span className="text-faint">{label.slice(0, slash + 1)}</span>}
          <span className={`${c.status === 'D' ? 'line-through' : ''} ${viewed?.isViewed(c.path) ? 'text-faint' : ''}`}>{label.slice(slash + 1)}</span>
        </span>
        {!!counts.get(c.path) && (
          <span className="flex items-center gap-0.5 text-[11px] text-muted" title={`${counts.get(c.path)} comment${counts.get(c.path) === 1 ? '' : 's'} on this file`} data-testid="file-comment-count">
            <IconComment width={11} height={11} />
            {counts.get(c.path)}
          </span>
        )}
        {viewed?.isViewed(c.path) && (
          <span className="text-[11px] text-add" title="Viewed on GitHub">
            ✓
          </span>
        )}
        <span className={`font-mono text-[11px] ${STATUS_COLOR[c.status]}`}>{c.status}</span>
        <span className="w-16 text-right font-mono text-[11px]">
          {c.additions > 0 && <span className="text-add">+{fmt(c.additions)}</span>}
          {c.deletions > 0 && <span className="ml-1 text-del">-{fmt(c.deletions)}</span>}
        </span>
      </button>
    )
  }
  const renderTree = (nodes: ChangeNode<FileChange>[], depth: number): React.ReactNode =>
    nodes.map((n) => {
      if (n.item) return row(n.item, n.name, 30 + depth * 14)
      const isOpen = !closed.has(n.path)
      return (
        <div key={n.path}>
          <button
            onClick={() => {
              const next = new Set(closed)
              if (isOpen) next.add(n.path)
              else next.delete(n.path)
              setClosed(next)
            }}
            className="flex w-full items-center gap-1 py-1.5 pr-4 text-left text-muted hover:bg-hover"
            style={{ paddingLeft: 12 + depth * 14 }}
            title={n.path}
          >
            {isOpen ? <IconDown className="shrink-0 text-faint" /> : <IconRight className="shrink-0 text-faint" />}
            <span className="truncate">{n.name}</span>
          </button>
          {isOpen && n.children && renderTree(n.children, depth + 1)}
        </div>
      )
    })
  if (changes.length === 0)
    return (
      <div>
        {toggle}
        <div className="p-6 text-center text-faint">{since.on ? 'Nothing changed in the PR since your review' : 'No changes yet'}</div>
      </div>
    )
  return (
    <div>
      {toggle}
      <div className="flex items-center px-4 py-2 text-muted">
        <span className="flex-1">
          {changes.length} file{changes.length === 1 ? '' : 's'} changed
          {viewed && viewed.count > 0 && <span className="ml-2 text-faint">{viewed.count} viewed</span>}
        </span>
        <span className="mr-3 flex rounded-md border border-line p-0.5 text-[11px]" role="group" aria-label="File list view">
          {(['tree', 'flat'] as const).map((v) => (
            <button
              key={v}
              data-testid={`changes-view-${v}`}
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={`rounded px-1.5 py-px ${view === v ? 'bg-raised text-fg' : 'text-faint hover:text-fg'}`}
            >
              {v === 'tree' ? 'Tree' : 'Flat'}
            </button>
          ))}
        </span>
        <span className="font-mono text-[11px]">
          <span className="text-add">+{fmt(add)}</span> <span className="text-del">-{fmt(del)}</span>
        </span>
      </div>
      {view === 'flat' ? changes.map((c) => row(c, c.path, 16)) : renderTree(changeTree(changes), 0)}
    </div>
  )
}

/** Tree groups the changed files into folders, as on GitHub; Flat lists every path. Remembered across workspaces. */
function useChangesView() {
  const [view, setView] = useState<ChangesView>(() => (localStorage.getItem('changesView') === 'tree' ? 'tree' : 'flat'))
  return [view, (v: ChangesView) => { localStorage.setItem('changesView', v); setView(v) }] as const
}

export function prPrompt(ws: Workspace, baseBranch: string, draft: boolean, reviewFirst = false) {
  return [
    `Create a ${draft ? 'draft ' : ''}pull request for the work on this branch (${ws.branch}).`,
    ...(reviewFirst
      ? [
          `0. First have the reviewer subagent (Agent tool, subagent_type "reviewer") review the changes against \`${baseBranch}\`. If it reports any P0 or P1 finding, stop before committing: list those findings and ask whether to fix them first or open the PR anyway.`
        ]
      : []),
    '1. Review `git status` and the diff, then commit any uncommitted changes with a clear message.',
    `2. Push the branch: \`git push -u origin ${ws.branch}\`.`,
    `3. Open the PR against \`${baseBranch}\` with \`gh pr create${draft ? ' --draft' : ''}\`, a concise title, and a description of what changed and why.`,
    'Reply with the PR URL.'
  ].join('\n')
}

function PrButton({ ws, hasChanges }: { ws: Workspace; hasChanges: boolean }) {
  const { stats, repo, queued, chatId, agentBusy, prVersion, theirs, drafts } = useStore(
    useShallow((s) => {
      const chats = s.chats.filter((c) => c.workspaceId === ws.id)
      const active = s.activeChat[ws.id]
      return {
        stats: s.stats[ws.id],
        repo: s.repos.find((r) => r.id === ws.repoId),
        queued: s.prQueue[ws.id],
        chatId: active && chats.some((c) => c.id === active) ? active : chats[0]?.id,
        agentBusy: chats.some((c) => c.status === 'running'),
        prVersion: s.prVersion[ws.id] ?? 0,
        theirs: isTheirs(s.prReview[ws.id]?.info),
        drafts: (s.codeComments[ws.id] ?? []).filter((c) => destOf(c) === 'github').length
      }
    })
  )
  // Which workspace `pr` was loaded for. Until it matches, the PR state is unknown and nothing renders,
  // so switching workspaces never flashes "Create PR" (or the last workspace's PR) before GitHub answers.
  const [loaded, setLoaded] = useState<{ wsId: string; pr: PrInfo | null } | null>(null)
  const pr = loaded?.wsId === ws.id ? loaded.pr : null
  const setPr = (p: PrInfo | null) => setLoaded({ wsId: ws.id, pr: p })
  const [menuAt, setMenuAt] = useState<{ top: number; right: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [allComments, setComments] = useState<PrComment[]>([])
  const [viewer, setViewer] = useState<{ top: number; right: number } | null>(null)
  const [describing, setDescribing] = useState(false)
  const ignored = repo?.ignoredCommenters
  const comments = withoutIgnored(allComments, ignored)
  const [checks, setChecks] = useState<CheckRun[]>([])
  const [addedAt, setAddedAt] = useState(() => localStorage.getItem(addedKey(ws.id)) ?? undefined)
  const [handed, setHanded] = useState(() => loadHanded(ws.id))

  useEffect(() => {
    if (!menuAt) return
    const off = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenuAt(null)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenuAt(null)
    window.addEventListener('mousedown', off)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', off)
      window.removeEventListener('keydown', esc)
    }
  }, [!!menuAt])

  useEffect(() => {
    let live = true
    const load = () =>
      void window.api.getPr(ws.id).then((p) => {
        if (!live) return
        setLoaded({ wsId: ws.id, pr: p })
        const set = (v: { pr: PrInfo; info: PrReviewInfo } | null) => {
          const st = useStore.getState()
          st.set({ prReview: { ...st.prReview, [ws.id]: v } })
        }
        if (!p) set(null)
        // Feedback, who wrote the PR and who is signed in: the diff and Review tab use these too.
        window.api.getPrReview(ws.id).then(
          (r) => {
            if (!live) return
            set(r)
            setComments(r && r.pr.state === 'OPEN' ? r.info.feedback : [])
          },
          () => {}
        )
        if (p?.state !== 'OPEN') return setChecks([])
        window.api.getChecks(ws.id).then((c) => live && setChecks(c), () => {})
      }, () => {
        // GitHub unreachable: keep what this workspace last showed, or offer Create PR if it never loaded.
        if (live) setLoaded((l) => (l?.wsId === ws.id ? l : { wsId: ws.id, pr: null }))
      })
    setAddedAt(localStorage.getItem(addedKey(ws.id)) ?? undefined)
    setHanded(loadHanded(ws.id))
    load()
    return () => {
      live = false
    }
    // prVersion: the PR watcher in the main process saw a change on GitHub.
  }, [ws.id, ws.branch, ws.prNumber, stats, agentBusy, prVersion])

  const create = async (draft: boolean) => {
    setMenuAt(null)
    if (!chatId) return
    const st = useStore.getState()
    st.setActiveChat(ws.id, chatId)
    try {
      const chat = st.chats.find((c) => c.id === chatId)
      const { extras } = st.settings
      const reviewFirst = extras.agents.reviewer && extras.reviewBeforePr && (!chat || isClaudeModel(chat.model))
      const base = ws.stack ? prBaseFor(ws.stack, ws.branch, repo?.defaultBranch ?? 'main') : targetBranch(ws)
      await window.api.sendMessage(chatId, prPrompt(ws, base, draft, reviewFirst))
    } catch (e) {
      reportError(e)
    }
  }

  const fresh = freshFeedback(comments, addedAt, [...handed, ...(queued ?? []).map((c) => c.id)])

  /**
   * Conductor's "Add all comments to chat", as chips in the composer: the person sends them, with anything
   * they type, when they choose. Queuing counts as handing them off, so the button moves on to what's next.
   */
  const addComments = (items = comments) => {
    setMenuAt(null)
    if (!chatId || !items.length) return
    queuePrComments(ws.id, chatId, items)
    // Picked one by one: remember which, since older ones may still be waiting. All of them: move the marker.
    if (items.length < comments.length) {
      const next = [...new Set([...handed, ...items.map((c) => c.id)])].slice(-200)
      localStorage.setItem(handedKey(ws.id), JSON.stringify(next))
      return setHanded(next)
    }
    const newest = items.reduce((m, c) => (c.createdAt > m ? c.createdAt : m), addedAt ?? '')
    localStorage.setItem(addedKey(ws.id), newest)
    setAddedAt(newest)
  }

  /** Leaves a commenter (usually a bot) out of this repo's PR feedback, or brings them back. */
  const setIgnored = (logins: string[]) => {
    if (!repo) return
    const next = logins.length ? logins : undefined
    void window.api.setRepoIgnoredCommenters(repo.id, logins).then(
      () => useStore.getState().set({ repos: useStore.getState().repos.map((r) => (r.id === repo.id ? { ...r, ignoredCommenters: next } : r)) }),
      reportError
    )
  }
  const openViewer = (e: React.MouseEvent) => {
    setMenuAt(null)
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setViewer({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) })
  }

  /** Starts a new branch built on this PR's branch, turning the workspace into a stack. */
  const stackOnTop = async () => {
    setMenuAt(null)
    try {
      await window.api.stackAddLayer(ws.id)
      useStore.getState().set({ rightTab: 'stack' })
    } catch (e) {
      reportError(e)
    }
  }

  const markReady = async () => {
    setMenuAt(null)
    setBusy(true)
    try {
      await window.api.markPrReady(ws.id)
      setPr(await window.api.getPr(ws.id))
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }

  /** GitHub's "Update branch": merges the base branch in, so the PR is tested against what it will land on. */
  const updateBranch = async () => {
    setMenuAt(null)
    setBusy(true)
    try {
      await window.api.updatePrBranch(ws.id)
    } catch (e) {
      reportError(e)
    } finally {
      // Also after a failure: GitHub may have the update even when the worktree couldn't take it.
      setPr(await window.api.getPr(ws.id).catch(() => pr))
      setBusy(false)
    }
  }

  const merge = async () => {
    setMenuAt(null)
    setBusy(true)
    try {
      await window.api.mergePr(ws.id)
      setPr(await window.api.getPr(ws.id))
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }

  const sum = summarizeChecks(checks)
  const action = pr ? nextPrAction(pr, sum) : null
  const ask = async (text: string) => {
    if (!chatId) return
    useStore.getState().setActiveChat(ws.id, chatId)
    try {
      await window.api.sendMessage(chatId, text)
    } catch (e) {
      reportError(e)
    }
  }
  const { mode } = useWorkspaceMode(ws)
  // The Address button already says how many comments are new; the count would only crowd the header.
  const addressing = !!pr && mode !== 'review' && action !== 'resolve' && action !== 'fix' && action !== 'merge' && pr.state === 'OPEN' && fresh.length > 0
  const color = pr?.state === 'MERGED' ? 'text-violet-400' : pr?.state === 'CLOSED' ? 'text-del' : pr?.isDraft ? 'text-muted' : 'text-add'
  // No default while the PR lookup is in flight: the chip and button appear once we know.
  if (loaded?.wsId !== ws.id) return null
  return (
    <>
      {pr && (
        <button
          className={`no-drag flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-hover ${color}`}
          onClick={() => void window.api.openExternal(pr.url)}
          title={[
            `${pr.state === 'MERGED' ? 'Merged' : pr.state === 'CLOSED' ? 'Closed' : pr.isDraft ? 'Draft' : 'Open'}: ${pr.title}`,
            sum.total ? (sum.failed.length ? `Failing: ${sum.failed.map((c) => c.name).join(', ')}` : sum.pending ? `${sum.pending} checks running` : 'All checks passed') : '',
            comments.length ? `${comments.length} open comment${comments.length === 1 ? '' : 's'}` : '',
            'Click to open on GitHub'
          ].filter(Boolean).join('\n')}
        >
          <IconPR /> #{pr.number}
          {pr.state === 'OPEN' && sum.total > 0 &&
            (sum.pending && !sum.failed.length ? (
              <span className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-faint border-t-fg" />
            ) : (
              <span className={`h-2 w-2 rounded-full ${sum.failed.length ? 'bg-del' : 'bg-add'}`} />
            ))}
        </button>
      )}
      {pr && pr.state === 'OPEN' && !addressing && (comments.length > 0 || allComments.length > 0) && (
        <button
          className={`no-drag flex items-center gap-0.5 rounded-md px-1 py-1 hover:bg-hover ${fresh.length && addedAt ? 'text-accent' : 'text-muted'}`}
          onClick={openViewer}
          title="Show the PR's open comments"
          data-testid="pr-comments-count"
        >
          <IconComment width={12} height={12} /> {comments.length}
        </button>
      )}
      {viewer && pr &&
        createPortal(
          <PrCommentsViewer
            at={viewer}
            pr={pr}
            comments={comments}
            hidden={allComments.length - comments.length}
            ignored={ignored ?? []}
            canAdd={!!chatId && mode === 'build'}
            add={(items) => {
              addComments(items)
              setViewer(null)
            }}
            ignore={(login) => setIgnored([...(ignored ?? []), login])}
            unignore={(login) => setIgnored((ignored ?? []).filter((x) => loginKey(x) !== loginKey(login)))}
            close={() => setViewer(null)}
          />,
          document.body
        )}
      {describing && pr && (
        <PrDescriptionDialog
          ws={ws}
          pr={pr}
          readOnly={pr.state !== 'OPEN'}
          onClose={() => setDescribing(false)}
          onSaved={() => void window.api.getPr(ws.id).then((p) => setPr(p), () => {})}
        />
      )}
      {/* One line, never squeezed by the breadcrumb; the button's tint follows the rounded border. */}
      <div className="no-drag relative flex shrink-0 items-center rounded-md border border-line whitespace-nowrap [&>button:first-child]:rounded-l-md [&>button:last-of-type]:rounded-r-md">
        {pr && mode === 'review' ? (
          <button
            className="flex items-center gap-1.5 bg-sky-400/15 px-2.5 py-1 text-sky-400 hover:bg-sky-400/25"
            onClick={() => useStore.getState().set({ rightTab: 'review' })}
            title="Approve, request changes or comment, with your line comments, in one GitHub review"
          >
            <IconEye /> Submit review{drafts > 0 ? ` (${drafts})` : ''}
          </button>
        ) : pr && action === 'resolve' ? (
          <button className="flex items-center gap-1.5 px-2.5 py-1 text-amber-400 hover:bg-hover disabled:opacity-40" disabled={agentBusy} onClick={() => void ask(resolveConflictsPrompt(pr, pr.baseRefName ?? targetBranch(ws)))} title="Ask the agent to merge the base branch and resolve conflicts">
            <IconPR /> Resolve conflicts
          </button>
        ) : pr && action === 'fix' ? (
          <button className="flex items-center gap-1.5 px-2.5 py-1 text-del hover:bg-hover disabled:opacity-40" disabled={agentBusy} onClick={() => void ask(fixChecksPrompt(pr, sum.failed))} title="Ask the agent to fix the failing checks">
            <IconPR /> Fix checks
          </button>
        ) : pr && pr.state === 'OPEN' && fresh.length > 0 && action !== 'merge' ? (
          <button className="flex items-center gap-1.5 bg-accent/15 px-2.5 py-1 text-accent hover:bg-accent/25" onClick={() => addComments(fresh)} title="Add the new review comments to the chat box, to send when you're ready">
            <IconComment /> Address {fresh.length} comment{fresh.length === 1 ? '' : 's'}
          </button>
        ) : pr && action === 'merge' ? (
          <button className="flex items-center gap-1.5 bg-add/15 px-2.5 py-1 text-add hover:bg-add/25 disabled:opacity-40" disabled={busy} onClick={() => void merge()} title={`Squash and merge #${pr.number}`}>
            <IconPR /> {busy ? 'Merging…' : 'Merge'}
          </button>
        ) : pr ? (
          <button className={`flex items-center gap-1.5 px-2.5 py-1 hover:bg-hover ${color}`} onClick={() => (pr.isDraft && pr.state === 'OPEN' ? void markReady() : void window.api.openExternal(pr.url))} title={action === 'review' ? 'Waiting for an approving review' : action === 'waiting' ? 'Checks are running' : pr.title}>
            <IconPR /> {pr.state === 'MERGED' ? 'Merged' : pr.state === 'CLOSED' ? 'Closed' : pr.isDraft ? 'Mark ready' : action === 'review' && !theirs ? 'Waiting for review' : action === 'waiting' ? 'Checks running' : 'View on GitHub'}
          </button>
        ) : (
          <button
            className="flex items-center gap-1.5 px-2.5 py-1 hover:bg-hover disabled:opacity-40"
            disabled={agentBusy || (!hasChanges && !stats?.files)}
            onClick={() => void create(true)}
            title={agentBusy ? 'Wait for the agent to finish' : 'Ask the agent to commit, push and open a draft PR'}
          >
            <IconPR /> Create PR
          </button>
        )}
        <button
          title="More PR actions"
          className="border-l border-line px-1.5 py-1 hover:bg-hover"
          onClick={(e) => {
            if (menuAt) return setMenuAt(null)
            const r = e.currentTarget.getBoundingClientRect()
            setMenuAt({ top: r.bottom + 4, right: Math.max(8, window.innerWidth - r.right) })
          }}
        >
          <IconDown />
        </button>
        {menuAt &&
          createPortal(
            // Portaled out of the header's .drag / overflow-x-clip container so clicks are never swallowed or clipped.
            <div
              ref={menuRef}
              className="no-drag fixed z-50 w-max max-w-80 min-w-52 rounded-lg whitespace-normal border border-line bg-raised p-1 text-fg shadow-xl"
              style={menuAt}
              onMouseLeave={() => setMenuAt(null)}
            >
              {pr ? (
                <>
                  <MenuBtn label={`Open #${pr.number} on GitHub`} onClick={() => { setMenuAt(null); void window.api.openExternal(pr.url) }} />
                  <MenuBtn label={pr.state === 'OPEN' ? 'View or edit description' : 'View description'} onClick={() => { setMenuAt(null); setDescribing(true) }} />
                  {pr.state === 'OPEN' && sum.total > 0 && <MenuBtn label={sum.failed.length ? `Fix ${sum.failed.length} failing check${sum.failed.length === 1 ? '' : 's'}` : 'Show checks'} onClick={() => { setMenuAt(null); if (sum.failed.length && mode === 'build') void ask(fixChecksPrompt(pr, sum.failed)); else useStore.getState().set({ rightTab: 'checks' }) }} />}
                  {pr.state === 'OPEN' && mode === 'build' && <MenuBtn label={busy ? 'Merging…' : 'Squash and merge'} onClick={() => void merge()} />}
                  {pr.state === 'OPEN' && (comments.length > 0 || allComments.length > 0) && <MenuBtn label={`Show comments (${comments.length})`} onClick={openViewer} />}
                  {pr.state === 'OPEN' && mode === 'build' && comments.length > 0 && <MenuBtn label={`Add all comments to chat (${comments.length})`} onClick={() => addComments()} />}
                  {pr.state === 'OPEN' && pr.isDraft && <MenuBtn label={busy ? 'Marking ready…' : 'Mark ready for review'} onClick={() => void markReady()} />}
                  {canUpdateBranch(pr) && !agentBusy && (
                    <MenuBtn label={busy ? 'Updating…' : `Update branch${pr.behindBy ? ` (${pr.behindBy} behind ${pr.baseRefName ?? 'base'})` : ''}`} onClick={() => void updateBranch()} />
                  )}
                  {pr.state === 'OPEN' && mode === 'build' && <MenuBtn label={ws.stack ? 'Add a PR on top of the stack' : 'Stack a new PR on top'} onClick={() => void stackOnTop()} />}
                </>
              ) : (
                <>
                  <MenuBtn label="Create draft PR" onClick={() => void create(true)} />
                  <MenuBtn label="Create PR ready for review" onClick={() => void create(false)} />
                </>
              )}
            </div>,
            document.body
          )}
      </div>
    </>
  )
}

/** localStorage key for when a workspace's PR comments were last added to chat. */
const addedKey = (wsId: string) => `prCommentsAddedAt:${wsId}`
/** Comments added to chat one at a time, by id. */
const handedKey = (wsId: string) => `prCommentsHanded:${wsId}`
function loadHanded(wsId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(handedKey(wsId)) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

/** The PR's open feedback, readable in the app: add some or all to the chat box, or ignore an author in this repo. */
function PrCommentsViewer(p: {
  at: { top: number; right: number }
  pr: PrInfo
  comments: PrComment[]
  hidden: number
  ignored: string[]
  canAdd: boolean
  add: (items: PrComment[]) => void
  ignore: (login: string) => void
  unignore: (login: string) => void
  close: () => void
}) {
  const queued = useStore((s) => s.prQueue)
  const { close } = p
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])
  return (
    <div className="no-drag fixed inset-0 z-50" onMouseDown={(e) => e.target === e.currentTarget && p.close()}>
      <div
        className="absolute flex max-h-[70vh] w-[420px] flex-col rounded-lg border border-line bg-raised text-fg shadow-xl"
        style={{ top: p.at.top, right: p.at.right }}
        data-testid="pr-comments-viewer"
      >
        <div className="flex items-center gap-2 border-b border-line px-3 py-2">
          <span className="flex-1 font-semibold">
            Comments on #{p.pr.number} ({p.comments.length})
          </span>
          {p.canAdd && p.comments.length > 0 && (
            <button className="rounded-md bg-accent/15 px-2 py-0.5 text-[12px] text-accent hover:bg-accent/25" onClick={() => p.add(p.comments)}>
              Add all to chat
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {p.comments.length === 0 && <div className="px-3 py-3 text-[12px] text-faint">No open comments{p.hidden ? ' from authors you follow' : ''}.</div>}
          {p.comments.map((c) => (
            <PrCommentItem
              key={c.id}
              c={c}
              inChat={Object.values(queued).some((l) => l.some((x) => x.id === c.id))}
              canAdd={p.canAdd}
              add={() => p.add([c])}
              ignore={() => p.ignore(c.author)}
            />
          ))}
        </div>
        {p.ignored.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line px-3 py-2 text-[11.5px] text-faint">
            <span>Ignored in this repo{p.hidden ? ` (${p.hidden} hidden)` : ''}:</span>
            {p.ignored.map((l) => (
              <span key={l} className="flex items-center gap-1 rounded bg-hover px-1.5 py-0.5">
                @{l}
                <button className="hover:text-fg" title={`Show comments by @${l} again`} onClick={() => p.unignore(l)}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** Taller than this, a comment shows "Show more" instead of all of it. */
const COMMENT_CLAMP_PX = 160

/**
 * One comment in the viewer: who and what kind, the formatted text (clamped, with "Show more"),
 * then its links. Nothing appears or disappears on hover, so the row never reflows under the mouse.
 */
function PrCommentItem(p: { c: PrComment; inChat: boolean; canAdd: boolean; add: () => void; ignore: () => void }) {
  const { c } = p
  const body = readableBody(c.body ?? '') || 'Changes requested.'
  const [open, setOpen] = useState(false)
  const [tall, setTall] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (ref.current) setTall(ref.current.scrollHeight > COMMENT_CLAMP_PX + 8)
  }, [body])
  const replies = c.replies?.length ?? 0
  const where = feedbackWhere(c)
  const tone = c.kind === 'review' && c.state === 'CHANGES_REQUESTED' ? 'bg-del/15 text-del' : c.kind === 'review' && c.state === 'APPROVED' ? 'bg-add/15 text-add' : 'bg-hover text-muted'
  return (
    <div className="border-b border-line px-3 py-2.5 last:border-0" data-testid="pr-comment">
      <div className="flex min-w-0 items-center gap-2 text-[11.5px]">
        <span className="shrink-0 font-medium">@{c.author}</span>
        <span className={`min-w-0 truncate rounded px-1.5 py-px ${c.kind === 'inline' ? 'font-mono' : ''} ${tone}`} title={c.path ?? where}>
          {c.kind === 'review' && c.state === 'APPROVED' ? 'approved' : where}
          {c.outdated ? ' (outdated)' : ''}
        </span>
        <span className="flex-1" />
        {p.canAdd &&
          (p.inChat ? (
            <span className="shrink-0 text-faint">In chat</span>
          ) : (
            <button className="shrink-0 rounded-md px-1.5 py-0.5 text-accent hover:bg-accent/15" onClick={p.add}>
              Add to chat
            </button>
          ))}
      </div>
      <div ref={ref} className={`relative mt-1.5 text-[12.5px] text-fg/85 ${open ? '' : 'overflow-hidden'}`} style={open ? undefined : { maxHeight: COMMENT_CLAMP_PX }}>
        <CommentBody text={body} />
        {tall && !open && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-linear-to-t from-raised" />}
      </div>
      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-faint">
        {tall && (
          <button className="hover:text-fg" onClick={() => setOpen(!open)}>
            {open ? 'Show less' : 'Show more'}
          </button>
        )}
        {replies > 0 && (
          <span>
            {replies} repl{replies === 1 ? 'y' : 'ies'}
          </span>
        )}
        <span className="flex-1" />
        <button className="hover:text-fg" onClick={() => void window.api.openExternal(c.url)} title="Open this comment on GitHub">
          GitHub
        </button>
        <button className="hover:text-fg" onClick={p.ignore} title={`Leave comments by @${c.author} out of this repo's PR feedback`}>
          Ignore @{c.author}
        </button>
      </div>
    </div>
  )
}

function MenuBtn(p: { label: string; onClick: (e: React.MouseEvent) => void }) {
  return (
    <button onClick={p.onClick} className="block w-full rounded px-2 py-1.5 text-left hover:bg-hover">
      {p.label}
    </button>
  )
}

/**
 * The right panel's frame: sized by its left edge (shared/panelWidths.ts), or filling the chat
 * area when expanded (⌘⇧E). The chat keeps at least CHAT_MIN pixels, also as the window narrows.
 */
function RightAside({ children, testId }: { children: React.ReactNode; testId?: string }) {
  const { expanded, sidebarOpen, sidebarWidthSetting, rightWidthSetting } = useStore(
    useShallow((s) => ({
      expanded: s.rightExpanded,
      sidebarOpen: s.sidebarOpen,
      sidebarWidthSetting: s.settings.sidebarWidth,
      rightWidthSetting: s.settings.rightWidth
    }))
  )
  // The width keeps room for the chat, so it's worked out again when the window is resized.
  const [, setTick] = useState(0)
  useEffect(() => {
    const onResize = () => setTick((n) => n + 1)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const side = sidebarOpen ? sidebarWidth(sidebarWidthSetting) : 0
  const width = rightWidth(rightWidthSetting, window.innerWidth, side)
  return (
    <aside
      data-testid={testId ?? 'right-panel'}
      data-expanded={expanded || undefined}
      className={`relative flex min-w-0 flex-col border-l border-line bg-panel ${expanded ? 'flex-1' : 'shrink-0'}`}
      style={expanded ? undefined : { width, maxWidth: `max(${RIGHT.min}px, calc(100vw - ${side}px - ${CHAT_MIN}px))` }}
    >
      {!expanded && (
        <PanelEdge
          side="left"
          min={RIGHT.min}
          max={() => rightMax(window.innerWidth, side)}
          hint={keyLabel('drag far right to hide (⌘⌥B)')}
          onCommit={(w) => savePanelWidth('rightWidth', w)}
          onReset={() => savePanelWidth('rightWidth', RIGHT.def)}
          onClose={() => closeRightPane()}
        />
      )}
      {children}
    </aside>
  )
}

/** Expand the right panel over the chat area, or put it back (⌘⇧E). */
function ExpandButton() {
  const expanded = useStore((st) => st.rightExpanded)
  return (
    <button
      data-testid="expand-right"
      className={`no-drag rounded-md border border-line p-[7px] hover:bg-hover ${expanded ? 'bg-raised text-fg' : 'text-muted'}`}
      title={keyLabel(expanded ? 'Restore (⌘⇧E or Esc)' : 'Expand (⌘⇧E)')}
      onClick={() => toggleRightExpanded()}
    >
      {expanded ? <IconCollapse width={13} height={13} /> : <IconExpand width={13} height={13} />}
    </button>
  )
}

/**
 * The right panel beside an orchestrator, including a project's orchestrator chat and its threads.
 * It runs in the repo's own checkout and has no branch of its own, so it gets only the Usage tab:
 * the graphs for the chat or thread open in the center.
 */
export function OrchestratorPanel({ ws }: { ws: Workspace }) {
  const label = useStore((s) => (ws.groupId ? s.groups.find((g) => g.id === ws.groupId)?.name : undefined) ?? s.repos.find((r) => r.id === ws.repoId)?.name)
  return (
    <RightAside testId="orchestrator-panel">
      <div className="drag flex h-11 shrink-0 items-center gap-2 border-b border-line px-3 text-[12.5px]">
        <TitleBarSpacer />
        <span className="shrink-0 font-medium">Analytics</span>
        <span className="mr-auto truncate text-faint">{label} / Orchestrator</span>
        <ExpandButton />
        <PaneClose testId="close-right" onClose={() => closeRightPane(ws)} title={keyLabel('Hide analytics (⌘⌥B)')} />
      </div>
      <div className="flex h-10 shrink-0 items-center gap-1 px-2">
        <span className="rounded-md bg-raised px-2.5 py-1 text-fg">Usage</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <GraphsTab ws={ws} />
      </div>
    </RightAside>
  )
}

/** The usage graphs for the chat open in the center, sized for the side panel. */
function GraphsTab({ ws }: { ws: Workspace }) {
  const chat = useStore((s) => {
    const chats = s.chats.filter((c) => c.workspaceId === ws.id)
    return chats.find((c) => c.id === s.activeChat[ws.id]) ?? chats[0]
  })
  if (!chat) return <div className="px-4 py-6 text-center text-faint">No chats yet.</div>
  return (
    <div>
      <div className="flex items-center gap-2 px-3 pt-2 text-[12px]">
        <span className="truncate text-muted">{chat.title}</span>
        <button className="ml-auto shrink-0 text-faint hover:text-fg" onClick={() => useStore.getState().set({ modal: 'usage', usageChat: chat.id })}>
          Open larger
        </button>
      </div>
      <UsageGraphs key={chat.id} chat={chat} compact />
    </div>
  )
}
