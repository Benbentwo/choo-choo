import { ArtifactView, useArtifactTitle } from './ArtifactView'
import { IconArtifact } from '../icons'
import { lightsGap } from '../platform'
import { useChatWidth } from '../chatWidth'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { TitleBarSpacer } from './TitleBarSpacer'
import { keyLabel } from '../keys'
import { createPortal } from 'react-dom'
import { isClaudeModel, providerOfModel, PROVIDERS } from '@shared/models'
import type { Workspace } from '@shared/types'
import { ProjectIcon } from './ProjectIcon'
import * as L from '@shared/layout'
import { CHAT_MIN, THREADS } from '@shared/panelWidths'
import {
  useStore,
  openGroupOrchestrator,
  newChatTab,
  closeChatTab,
  refreshState,
  reportError,
  nextUnread,
  goToNextUnread,
  closeReflect,
  focusGroup,
  setGroupActive,
  setGroupDoc,
  closeGroupDoc,
  closeGroupDocs,
  moveDocTab,
  splitDocOut,
  addTerminalTab,
  closeTerminalTab,
  mergeGroups,
  closePane,
  dropTab,
  type DragItem
} from '../store'
import { IconDots, IconPlus, IconRight, IconSidebar, IconX, IconTerminal, IconSplitRight, IconSplitDown, IconBranch, IconTool, IconEye } from '../icons'
import { Menu } from './Menu'
import { ChatView } from './ChatView'
import { Composer } from './Composer'
import { DiffView } from './DiffView'
import { PlanView } from './PlanView'
import { FileView } from './FileView'
import { ReflectView, SessionFeedback } from './Reflect'
import { PhonePanel } from './PhonePanel'
import { DesktopPanel } from './DesktopPanel'
import { CloudPanel, RunInCloudDialog } from './CloudPanel'
import { StackSwitcher } from './Stack'
import { TerminalView } from './TerminalView'
import { Stats } from './Stats'
import { PaneGrip, RepoChip, PaneMenuItems, DropOverlay, Dividers } from './Panes'
import { ThreadsPanel } from './Projects'
import { PaneToggle, RightPaneToggle, TerminalPaneToggle } from './PaneToggle'
import { routerChat, workspaceThread } from '@shared/projects'
import { isTheirs, prOwnerLabel } from '@shared/prReview'
import { usePrReview, useWorkspaceMode, type WsMode } from '../prReview'

/**
 * One workspace in a pane: a header, then its groups of chat tabs. Alone in the window it looks
 * like it always did (`framed` false); beside other panes it gets a pane header that names its
 * repo and workspace plainly.
 */
export function Center({ ws, leaf, framed, focused }: { ws: Workspace; leaf: L.Leaf; framed: boolean; focused: boolean }) {
  const { active, chatCount, threadsExpandedStore } = useStore(
    useShallow((s) => {
      const chats = s.chats.filter((c) => c.workspaceId === ws.id)
      return {
        active: chats.find((c) => c.id === s.activeChat[ws.id]) ?? chats[0],
        chatCount: chats.length,
        threadsExpandedStore: s.threadsExpanded
      }
    })
  )
  const [reflecting, setReflecting] = useState(false)
  const [cloudDialog, setCloudDialog] = useState(false)
  const view = leaf.view.kind === 'workspace' ? leaf.view : null
  // A project's orchestrator: one chat at a time, picked from the Threads panel instead of tabs.
  const project = isProject(ws)
  const [threadsOpen, setThreadsOpen] = useState(() => localStorage.getItem('threads-panel') !== 'closed')
  // A pane too narrow for the chat and the Threads panel side by side (a half-width split pane) keeps the
  // panel out of the chat's way: its toggle opens it expanded instead, and it closes once a thread is picked.
  const box = useRef<HTMLDivElement>(null)
  const narrow = useNarrow(box, THREADS.min + CHAT_MIN)
  // Expanded, the Threads panel takes the pane's body in place of the chat.
  const threadsExpanded = project && (threadsOpen || narrow) && threadsExpandedStore
  const threadsShown = narrow ? threadsExpanded : threadsOpen
  const toggleThreads = (open: boolean) => {
    if (narrow) return useStore.getState().set({ threadsExpanded: open })
    setThreadsOpen(open)
    if (!open) useStore.getState().set({ threadsExpanded: false })
    try {
      localStorage.setItem('threads-panel', open ? 'open' : 'closed')
    } catch {
      /* storage unavailable */
    }
  }

  useEffect(() => {
    if (chatCount === 0) void newChatTab(ws.id)
  }, [ws.id, chatCount])

  if (!view) return null
  const groups = L.leavesOf(view.inner)
  const { leaves: boxes, dividers } = L.boxes(view.inner)
  const multiGroup = groups.length > 1

  const menu = (close: () => void) => (
    <WorkspaceMenu ws={ws} close={close} onReflect={() => setReflecting(true)} onCloud={() => setCloudDialog(true)} leaf={leaf} framed={framed} multiGroup={multiGroup} />
  )

  const main = (
    <main className="flex h-full min-w-0 flex-1 flex-col bg-bg">
      {framed ? (
        <WorkspacePaneHeader ws={ws} leaf={leaf} focused={focused} menu={menu} threads={project ? { open: threadsShown, toggle: toggleThreads } : undefined} />
      ) : (
        <ClassicHeader ws={ws} menu={menu} threads={project ? { open: threadsShown, toggle: toggleThreads } : undefined} />
      )}
      <div className="relative min-h-0 flex-1">
        {threadsExpanded ? (
          <ThreadsPanel ws={ws} activeId={active?.id} expanded onClose={() => toggleThreads(false)} />
        ) : (
          <>
        {groups.map((g) => {
          const b = boxes.get(g.id)!
          return (
            <div
              key={g.id}
              data-group={g.id}
              className={`absolute flex flex-col ${b.x > 0 ? 'border-l border-line' : ''} ${b.y > 0 ? 'border-t border-line' : ''}`}
              style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
              onMouseDownCapture={() => focusGroup(leaf.id, g.id)}
            >
              <GroupView ws={ws} leaf={leaf} group={g} focused={focused && view.focusGroup === g.id} accent={multiGroup && view.focusGroup === g.id} />
            </div>
          )
        })}
        <Dividers dividers={dividers} leafId={leaf.id} inner />
          </>
        )}
      </div>
      {reflecting && <SessionFeedback ws={ws} archive={false} onClose={() => setReflecting(false)} />}
      {cloudDialog && active && <RunInCloudDialog chat={active} ws={ws} onClose={() => setCloudDialog(false)} />}
    </main>
  )
  return (
    <div ref={box} className="flex h-full min-w-0 flex-1">
      {main}
      {project && threadsOpen && !narrow && !threadsExpanded && <ThreadsPanel ws={ws} activeId={active?.id} onClose={() => toggleThreads(false)} />}
    </div>
  )
}

/** Whether the element is narrower than `min` pixels, kept up to date as it resizes. */
function useNarrow(ref: React.RefObject<HTMLElement | null>, min: number): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setNarrow(el.getBoundingClientRect().width < min)
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    return () => ro?.disconnect()
  }, [ref, min])
  return narrow
}

type ThreadsToggle = { open: boolean; toggle: (open: boolean) => void }
const isProject = (ws: Workspace) => !!ws.orchestrator && !!ws.groupId && !!useStore.getState().settings.experimentalProjects

/** A project orchestrator names the chat in view; other workspaces name their branch. */
function useTitles(ws: Workspace) {
  return useStore(
    useShallow((s) => {
      const project = !!ws.orchestrator && !!ws.groupId && !!s.settings.experimentalProjects
      const chats = s.chats.filter((c) => c.workspaceId === ws.id)
      const active = chats.find((c) => c.id === s.activeChat[ws.id]) ?? chats[0]
      const isRouter = project && active?.id === routerChat(s.chats, ws.id)?.id
      // A workspace a project started shows the project before its repo.
      const partOf = s.settings.experimentalProjects && !ws.orchestrator ? s.groups.find((g) => g.id === ws.orchestratorId) : undefined
      // …and the thread that owns it.
      const orchId = partOf ? s.workspaces.find((w) => w.orchestrator && w.groupId === partOf.id && !w.archived)?.id : undefined
      const ownerThread = partOf ? workspaceThread(ws, s.chats, orchId) : undefined
      const sub = project ? (isRouter ? 'Orchestrator chat' : `# ${active?.title ?? ''}`) : ws.orchestrator ? (ws.groupId ? `Orchestrator · ${ws.title}` : 'Orchestrator') : ws.branch
      return { project, partOf, ownerThread, sub, threadCount: chats.filter((c) => c.thread && !c.resolved).length }
    })
  )
}

function PartOf({ ws }: { ws: Workspace }) {
  const { partOf, ownerThread } = useTitles(ws)
  if (!partOf) return null
  return (
    <>
      <button className="no-drag shrink-0 text-muted hover:text-fg" onClick={() => void openGroupOrchestrator(partOf.id)} title="Open the project's orchestrator chat">
        <ProjectIcon group={partOf} size={12} className="mr-1 inline align-[-1px]" />
        {partOf.name}
      </button>
      <IconRight className="shrink-0 text-faint" />
      {ownerThread && (
        <>
          <button className="no-drag max-w-[200px] shrink-0 truncate text-muted hover:text-fg" onClick={() => void openGroupOrchestrator(partOf.id, ownerThread.id)} title="Open the thread that owns this work">
            # {ownerThread.title}
          </button>
          <IconRight className="shrink-0 text-faint" />
        </>
      )}
    </>
  )
}

function ThreadsButton({ ws, threads }: { ws: Workspace; threads?: ThreadsToggle }) {
  const { threadCount } = useTitles(ws)
  if (!threads) return null
  return (
    <PaneToggle testId="toggle-threads" open={threads.open} onToggle={() => threads.toggle(!threads.open)} title={`${threads.open ? 'Hide' : 'Show'} this project's threads`}>
      Threads <span className="text-faint">{threadCount}</span>
    </PaneToggle>
  )
}

/** The header the center always had: breadcrumb, workspace menu, and the right panel toggle. It's the window's title bar, so it drags the window. */
function ClassicHeader({ ws, menu, threads }: { ws: Workspace; menu: (close: () => void) => ReactNode; threads?: ThreadsToggle }) {
  const { repoName, sidebarOpen } = useStore(useShallow((s) => ({ repoName: s.repos.find((r) => r.id === ws.repoId)?.name, sidebarOpen: s.sidebarOpen })))
  const { project, sub } = useTitles(ws)
  return (
    <header className="drag flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
      <TitleBarSpacer />
      {/* Everything left of the pane toggles gives way first, so the toggles never slide under the right panel. */}
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap">
        {!sidebarOpen && (
          <button title="Show sidebar" className={`no-drag ${lightsGap()} shrink-0 rounded p-1 text-muted hover:bg-hover`} onClick={() => useStore.getState().set({ sidebarOpen: true })}>
            <IconSidebar width={16} height={16} />
          </button>
        )}
        <PartOf ws={ws} />
        <span className="text-muted">{project ? ws.title : repoName}</span>
        <IconRight className="text-faint" />
        {ws.stack ? (
          <>
            <span className="truncate">{ws.title}</span>
            <IconRight className="text-faint" />
            <StackSwitcher ws={ws} />
          </>
        ) : (
          <span className="no-drag selectable truncate">{sub}</span>
        )}
        <DotsMenu menu={menu} />
        {!ws.orchestrator && <ModeSwitch ws={ws} />}
        <ShareBadges ws={ws} />
      </div>
      <ThreadsButton ws={ws} threads={threads} />
      {!ws.orchestrator && <TerminalPaneToggle />}
      <RightPaneToggle ws={ws} />
    </header>
  )
}

/** A workspace pane's header beside other panes: repo chip / workspace name, then its branch, which gives way first when space is short. */
function WorkspacePaneHeader({ ws, leaf, focused, menu, threads }: { ws: Workspace; leaf: L.Leaf; focused: boolean; menu: (close: () => void) => ReactNode; threads?: ThreadsToggle }) {
  const { repoName, stats } = useStore(useShallow((s) => ({ repoName: s.repos.find((r) => r.id === ws.repoId)?.name, stats: s.stats[ws.id] })))
  const { project, sub } = useTitles(ws)
  const name = project ? sub : ws.orchestrator ? (ws.groupId ? `Orchestrator · ${ws.title}` : 'Orchestrator') : ws.title
  const showBranch = !ws.orchestrator && ws.branch && ws.branch !== ws.title
  return (
    <header className={`flex h-[42px] shrink-0 items-center gap-2 border-b border-line pr-1.5 pl-1 ${focused ? 'bg-accent/[0.07]' : 'bg-panel'}`}>
      <PaneGrip leafId={leaf.id} />
      <PartOf ws={ws} />
      {project ? <RepoChip name={ws.title} /> : repoName && <RepoChip name={repoName} />}
      <span className="shrink-0 text-[15px] text-faint">/</span>
      <StatusDot ws={ws} />
      <span className="shrink-0 text-[15px] font-bold whitespace-nowrap text-fg" title={name}>
        {name}
      </span>
      {ws.stack && <StackSwitcher ws={ws} />}
      {showBranch && (
        <span className="flex min-w-0 shrink-[1000] items-center gap-1 overflow-hidden font-mono text-[11px] whitespace-nowrap text-faint" title={ws.branch}>
          <IconBranch width={11} height={11} className="shrink-0" />
          <span className="truncate">{ws.branch}</span>
        </span>
      )}
      {!ws.orchestrator && <ModeSwitch ws={ws} />}
      <ShareBadges ws={ws} />
      <div className="min-w-0 flex-1" />
      <ThreadsButton ws={ws} threads={threads} />
      {!ws.orchestrator && (
        <span className="shrink-0">
          <Stats stats={stats} />
        </span>
      )}
      <DotsMenu menu={menu} align="right" />
      <button className="shrink-0 rounded p-1 text-faint hover:bg-hover hover:text-fg" title={keyLabel('Close pane (⌘⌥W). The workspace keeps running.')} onClick={() => closePane(leaf.id)}>
        <IconX />
      </button>
    </header>
  )
}

/** Green while an agent runs, amber when one needs you, blue with unread replies. */
export function StatusDot({ ws }: { ws: Workspace }) {
  const { running, asking, unread } = useStore(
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
      return { running, asking, unread }
    })
  )
  const cls = asking ? 'bg-amber-400' : running ? 'animate-pulse bg-add' : unread ? 'bg-sky-400' : 'bg-faint'
  return <span className={`h-2 w-2 shrink-0 rounded-full ${cls}`} title={asking ? 'Needs you' : running ? 'Running' : unread ? 'Unread' : 'Idle'} />
}

function ShareBadges({ ws }: { ws: Workspace }) {
  return (
    <>
      {ws.importedShare && <span className="shrink-0 text-[12px] text-faint">Shared by {ws.importedShare.sharedBy}</span>}
      {ws.share && (
        <button className="no-drag shrink-0 rounded px-1.5 py-0.5 text-[12px] text-add hover:bg-hover" onClick={() => useStore.getState().set({ modal: 'share' })} title="Shared with coworkers">
          Shared
        </button>
      )}
    </>
  )
}

export function DotsMenu({ menu, title = 'Workspace actions', align = 'left' }: { menu: (close: () => void) => ReactNode; title?: string; align?: 'left' | 'right' }) {
  // Where the menu opens, in window pixels. It's portaled to the body so a pane's border doesn't clip it.
  const [at, setAt] = useState<{ top: number; left?: number; right?: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const open = !!at
  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node) && setAt(null)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAt(null)
    window.addEventListener('mousedown', off)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('mousedown', off)
      window.removeEventListener('keydown', esc)
    }
  }, [open])
  const toggle = () => {
    if (open) return setAt(null)
    const r = ref.current!.getBoundingClientRect()
    // Start from the button's left or right edge, flipping when the menu wouldn't fit on screen.
    const W = window.innerWidth
    const right = align === 'right' ? r.right - 248 > 8 : r.left + 248 > W - 8
    setAt(right ? { top: r.bottom + 4, right: Math.max(8, W - r.right) } : { top: r.bottom + 4, left: Math.max(8, r.left) })
  }
  return (
    <div ref={ref} className="no-drag relative shrink-0">
      <button title={title} className={`rounded p-1 text-muted hover:bg-hover hover:text-fg ${open ? 'bg-hover text-fg' : ''}`} onClick={toggle}>
        <IconDots />
      </button>
      {at &&
        createPortal(
          <div
            ref={menuRef}
            className="no-drag fixed z-50 max-h-[calc(100vh-16px)] w-60 overflow-y-auto rounded-lg border border-line bg-raised p-1 shadow-xl"
            style={{ top: Math.min(at.top, window.innerHeight - 120), left: at.left, right: at.right }}
          >
            {menu(() => setAt(null))}
          </div>,
          document.body
        )}
    </div>
  )
}

function WorkspaceMenu(p: { ws: Workspace; leaf: L.Leaf; framed: boolean; multiGroup: boolean; close: () => void; onReflect: () => void; onCloud: () => void }) {
  const { ws, close } = p
  const active = useStore((s) => s.chats.find((c) => c.id === s.activeChat[ws.id]) ?? s.chats.find((c) => c.workspaceId === ws.id))
  const archive = async () => {
    close()
    try {
      await window.api.archiveWorkspace(ws.id)
      await refreshState()
      if (useStore.getState().selectedWs === ws.id) useStore.getState().selectWorkspace(null)
    } catch (e) {
      reportError(e)
    }
  }
  const run = (fn: () => void) => () => {
    close()
    fn()
  }
  return (
    <>
      <MenuItem label="Reveal in Finder" onClick={run(() => void window.api.revealInFinder(ws.path))} />
      <MenuItem label="Copy path" onClick={run(() => void navigator.clipboard.writeText(ws.path))} />
      <MenuItem label="Copy branch name" onClick={run(() => void navigator.clipboard.writeText(ws.branch))} />
      {(() => {
        if (!active) return null
        const p = providerOfModel(active.model)
        const resume =
          p === 'claude' && active.sdkSessionId
            ? `claude --resume ${active.sdkSessionId}`
            : p === 'google' && active.geminiSessionId
              ? active.geminiSessionId.startsWith('agy:')
                ? `agy --conversation ${active.geminiSessionId.slice(4)}`
                : `gemini --resume ${active.geminiSessionId}`
              : p === 'openai' && active.codexThreadId
                ? `codex resume ${active.codexThreadId}`
                : null
        if (!resume) return null
        return (
          <MenuItem
            label="Copy resume command"
            title={`Reopen this chat in ${PROVIDERS[p].label} from a terminal`}
            onClick={run(() => void navigator.clipboard.writeText(`cd '${ws.path.replace(/'/g, `'\\''`)}' && ${resume}`))}
          />
        )
      })()}
      {active && isClaudeModel(active.model) && <MenuItem label="Usage and context" onClick={run(() => useStore.getState().set({ modal: 'usage', usageChat: active.id }))} />}
      <MenuItem label="Reflect on this session…" onClick={run(p.onReflect)} />
      <MenuItem label={ws.share ? 'Sharing with coworkers…' : 'Share with coworkers…'} onClick={run(() => useStore.getState().set({ modal: 'share' }))} />
      {active && isClaudeModel(active.model) && !ws.orchestrator && !active.remote && active.sdkSessionId && active.status !== 'running' && (
        <MenuItem label="Continue on phone" onClick={run(() => void continueOnPhone(active.id))} />
      )}
      {!ws.orchestrator && active && !active.remote && active.status !== 'running' && isClaudeModel(active.model) && active.sdkSessionId && (
        <MenuItem label="Open in Claude desktop" hint="/desktop" onClick={run(() => void openInDesktop(active.id))} />
      )}
      {!ws.orchestrator && !ws.inPlace && active && !active.remote && active.status !== 'running' && <MenuItem label="Run in the cloud…" onClick={run(p.onCloud)} />}
      <MenuItem label="Open a terminal here" onClick={run(() => addTerminalTab(p.leaf.id))} />
      {p.multiGroup && <MenuItem label="Merge chats into one pane" onClick={run(() => mergeGroups(p.leaf.id))} />}
      <div className="my-1 border-t border-line" />
      <PaneMenuItems leafId={p.leaf.id} close={close} />
      <div className="my-1 border-t border-line" />
      <MenuItem label={ws.orchestrator ? 'Hide orchestrator' : 'Archive workspace'} danger={!ws.orchestrator} onClick={() => void archive()} />
    </>
  )
}

/** One group of tabs inside a workspace pane: chat and terminal tabs, plus a diff, file or Reflect shown in place of the chat. */
function GroupView({ ws, leaf, group, focused, accent }: { ws: Workspace; leaf: L.Leaf; group: L.Group; focused: boolean; accent: boolean }) {
  const width = useChatWidth()
  // useShallow compares only the top-level values, so the selector returns the store's own chats array
  // and the group's chats are worked out below. A list built inside the selector is new on every call,
  // which never compares equal and re-renders forever (React error 185).
  const { allChats, reflect, drag, hasNextUnread } = useStore(
    useShallow((s) => {
      const cur = s.selectedWs ? s.activeChat[s.selectedWs] : null
      const live = new Set(s.workspaces.filter((w) => !w.archived).map((w) => w.id))
      const unreadExists = focused && s.chats.some((c) => c.unread && c.id !== cur && live.has(c.workspaceId))
      return {
        allChats: s.chats,
        reflect: s.reflects[ws.id],
        drag: s.drag,
        hasNextUnread: unreadExists
      }
    })
  )
  const { chats, totalWsChats } = useMemo(() => {
    const wsChats = allChats.filter((c) => c.workspaceId === ws.id)
    const byId = new Map(wsChats.map((c) => [c.id, c]))
    return { chats: group.chats.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => !!c), totalWsChats: wsChats.length }
  }, [allChats, ws.id, group.chats])
  const activeTerm = group.active && group.terms.includes(group.active) ? group.active : null
  const active = activeTerm ? undefined : (chats.find((c) => c.id === group.active) ?? chats[0])
  const doc = group.doc
  const groups = leaf.view.kind === 'workspace' ? L.leavesOf(leaf.view.inner) : [group]
  const showReflectTab = reflect && (doc?.kind === 'reflect' || (!groups.some((g) => g.doc?.kind === 'reflect') && groups[0].id === group.id))
  const tabDrag = (drag?.kind === 'tab' || drag?.kind === 'doc') && drag.leafId === leaf.id ? drag : null
  // Right-click menu of a diff or file tab.
  const [docMenu, setDocMenu] = useState<{ doc: L.Doc; x: number; y: number } | null>(null)
  const project = isProject(ws)

  useEffect(() => {
    if (active && !useStore.getState().items[active.id]) {
      void window.api.getChatItems(active.id).then((items) => useStore.getState().setItems(active.id, items))
    }
  }, [active?.id])

  // Looking at a chat marks it read.
  useEffect(() => {
    if (active?.unread && !doc && active.status !== 'running') {
      void window.api.updateChat(active.id, { unread: false }).then((c) => useStore.getState().upsertChat(c))
    }
  }, [active?.id, active?.unread, doc])

  const underline = accent ? 'border-accent' : 'border-fg'
  const startTabDrag = (tabId: string) => (e: React.DragEvent) => {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', tabId)
    useStore.getState().set({ drag: { kind: 'tab', leafId: leaf.id, tabId } satisfies DragItem })
  }
  const endDrag = () => useStore.getState().set({ drag: null })

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-end gap-1 overflow-x-auto border-b border-line px-4 [scrollbar-width:none]">
        {(project ? chats.filter((c) => c.id === active?.id) : chats).map((c) => {
          const on = !doc && !activeTerm && c.id === active?.id
          return (
            <div
              key={c.id}
              draggable
              onDragStart={startTabDrag(c.id)}
              onDragEnd={endDrag}
              className={`group flex h-10 max-w-[220px] shrink-0 items-center gap-2 border-b-2 px-3 ${on ? `${underline} text-fg` : 'border-transparent text-muted hover:text-fg'}`}
            >
              <button className="truncate" onClick={() => setGroupActive(leaf.id, group.id, c.id)}>
                {c.status === 'running' && <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-add align-middle" />}
                {c.status !== 'running' && c.unread && c.id !== active?.id && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-sky-400 align-middle" />}
                {project && !c.thread ? 'Orchestrator chat' : c.title}
              </button>
              {totalWsChats > 1 && !project && (
                <button title="Close chat" className="invisible rounded text-faint group-hover:visible hover:text-fg" onClick={() => void closeChatTab(c.id)}>
                  <IconX width={12} height={12} />
                </button>
              )}
            </div>
          )
        })}
        {group.terms.map((t, i) => {
          const on = !doc && activeTerm === t
          return (
            <div
              key={t}
              draggable
              onDragStart={startTabDrag(t)}
              onDragEnd={endDrag}
              className={`group flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 ${on ? `${underline} text-fg` : 'border-transparent text-muted hover:text-fg'}`}
            >
              <button className="flex items-center gap-1.5" onClick={() => setGroupActive(leaf.id, group.id, t)}>
                <IconTerminal width={12} height={12} />
                Terminal{group.terms.length > 1 ? ` ${i + 1}` : ''}
              </button>
              <button title="Close terminal" className="invisible rounded text-faint group-hover:visible hover:text-fg" onClick={() => closeTerminalTab(leaf.id, t)}>
                <IconX width={12} height={12} />
              </button>
            </div>
          )
        })}
        {showReflectTab && (
          <div className={`flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 ${doc?.kind === 'reflect' ? `${underline} text-fg` : 'border-transparent text-muted hover:text-fg'}`}>
            <button onClick={() => setGroupDoc(leaf.id, group.id, { kind: 'reflect', path: 'Reflect' })}>Reflect</button>
            <button title="Close Reflect" className="text-faint hover:text-fg" onClick={() => closeReflect(ws.id)}>
              <IconX width={12} height={12} />
            </button>
          </div>
        )}
        {/* Accent rule between the chat and terminal tabs and the open file/diff tabs. */}
        {L.docTabs(group).length > 0 && (chats.length > 0 || group.terms.length > 0 || showReflectTab) && (
          <div data-tab-separator aria-hidden className="mx-1 h-4 w-px shrink-0 self-center bg-accent" />
        )}
        {L.docTabs(group).map((d) => {
          const on = !!doc && L.sameDoc(doc, d)
          return (
            <div
              key={`${d.kind}:${d.path}`}
              title={d.kind === 'plan' ? 'Plan' : d.path}
              data-doc-tab={d.path}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                if (d.kind !== 'plan') e.dataTransfer.setData('text/plain', d.path)
                useStore.getState().set({ drag: { kind: 'doc', leafId: leaf.id, groupId: group.id, doc: d } satisfies DragItem })
              }}
              onDragEnd={endDrag}
              onContextMenu={(e) => {
                e.preventDefault()
                setDocMenu({ doc: d, x: e.clientX, y: e.clientY })
              }}
              className={`group flex h-10 max-w-[260px] shrink-0 items-center gap-2 border-b-2 px-3 ${on ? `${underline} text-fg` : 'border-transparent text-muted hover:text-fg'}`}
            >
              <button className="flex min-w-0 items-center gap-2" onClick={() => setGroupDoc(leaf.id, group.id, d)}>
                {d.kind === 'plan' ? (
                  <span className="truncate text-[12px]">Plan</span>
                ) : d.kind === 'artifact' ? (
                  <ArtifactTabLabel url={d.path} />
                ) : (
                  <>
                    <span className="truncate font-mono text-[12px]">{d.path.split('/').pop()}</span>
                    <span className="text-[11px] text-faint">{d.kind === 'file' ? 'file' : 'diff'}</span>
                  </>
                )}
              </button>
              {on && (chats.length > 0 || group.terms.length > 0) && (
                <button title="Open beside the chat" className="text-faint hover:text-fg" onClick={() => splitDocOut(leaf.id, group.id, 'right')}>
                  <IconSplitRight width={12} height={12} />
                </button>
              )}
              <button title={d.kind === 'artifact' ? 'Close artifact' : 'Close file'} className={`${on ? '' : 'invisible group-hover:visible'} text-faint hover:text-fg`} onClick={() => closeGroupDoc(leaf.id, group.id, d)}>
                <IconX width={12} height={12} />
              </button>
            </div>
          )
        })}
        {(chats.length > 0 || groups.length === 1) && (
          <button
            className="mb-2.5 ml-1 shrink-0 rounded p-1 text-muted hover:bg-hover hover:text-fg"
            onClick={() => {
              focusGroup(leaf.id, group.id)
              void newChatTab(ws.id)
            }}
            title={project ? 'New thread' : keyLabel('New chat (⌘T)')}
          >
            <IconPlus />
          </button>
        )}
        <div className="flex-1" />
        {groups.length > 1 && (
          <button
            data-testid="unsplit"
            className="mb-2.5 shrink-0 rounded px-1.5 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-fg"
            onClick={() => mergeGroups(leaf.id)}
            title="Put every tab back into one group"
          >
            Unsplit
          </button>
        )}
      </div>

      {/*
        Artifact tabs stay loaded while another tab shows, so switching back doesn't reload the page or
        lose its place: the shown one fills the space, the others wait out of sight.
      */}
      {L.docTabs(group)
        .filter((d) => d.kind === 'artifact')
        .map((d) => {
          const on = doc?.kind === 'artifact' && doc.path === d.path
          return (
            <div key={d.path} className={on ? 'flex min-h-0 flex-1 flex-col' : 'pointer-events-none invisible absolute h-0 w-0 overflow-hidden'} aria-hidden={!on}>
              <ArtifactView url={d.path} />
            </div>
          )
        })}
      {/* An open diff or file takes the place of the chat history; the composer stays below it. */}
      {doc?.kind === 'artifact' ? null : doc?.kind === 'diff' ? (
        <DiffView ws={ws} file={doc.path} line={doc.line} />
      ) : doc?.kind === 'file' ? (
        <FileView ws={ws} file={doc.path} line={doc.line} />
      ) : doc?.kind === 'plan' ? (
        <PlanView chatId={doc.path} />
      ) : doc?.kind === 'reflect' && reflect ? (
        <ReflectView ws={ws} feedback={reflect.feedback} archiveAfter={reflect.archiveAfter} />
      ) : activeTerm ? (
        <div className="min-h-0 flex-1 bg-code p-2">
          <TerminalView key={activeTerm} id={activeTerm} workspaceId={ws.id} />
        </div>
      ) : active ? (
        <ChatView chat={active} />
      ) : (
        <div className="flex-1" />
      )}
      {active && !activeTerm && doc?.kind !== 'reflect' && (doc === null || chats.length > 0) ? (
        <>
          {!doc && hasNextUnread && (
            <div className={`mx-auto -mb-1 flex w-full ${width} justify-end px-8`}>
              <button className="flex items-center gap-1 rounded-md border border-line bg-panel px-2.5 py-1 text-[12px] hover:bg-hover" onClick={goToNextUnread}>
                Next unread <IconRight />
              </button>
            </div>
          )}
          {active.remote?.kind === 'phone' ? (
            <PhonePanel chat={active} ws={ws} />
          ) : active.remote?.kind === 'cloud' ? (
            <CloudPanel chat={active} ws={ws} />
          ) : active.remote?.kind === 'desktop' ? (
            <DesktopPanel chat={active} />
          ) : (
            <Composer chat={active} ws={ws} />
          )}
        </>
      ) : null}
      {tabDrag?.kind === 'tab' && <DropOverlay inner onDrop={(side) => dropTab(leaf.id, tabDrag.tabId, group.id, side)} canDrop={(side) => side !== undefined || L.groupOf(leaf.view.kind === 'workspace' ? leaf.view.inner : group, tabDrag.tabId)?.id !== group.id} />}
      {tabDrag?.kind === 'doc' && (
        <DropOverlay
          inner
          onDrop={(side) => moveDocTab(leaf.id, tabDrag.groupId, tabDrag.doc, group.id, side)}
          canDrop={(side) => tabDrag.groupId !== group.id || (side !== undefined && chats.length + group.terms.length + L.docTabs(group).length > 1)}
        />
      )}
      {docMenu && <DocTabMenu leafId={leaf.id} group={group} groups={groups} doc={docMenu.doc} at={docMenu} onClose={() => setDocMenu(null)} />}
    </div>
  )
}

/** Right-click menu of a diff or file tab. Closing applies to the file tabs of that group only; chats and terminals stay. */
function DocTabMenu({ leafId, group, groups, doc, at, onClose }: { leafId: string; group: L.Group; groups: L.Group[]; doc: L.Doc; at: { x: number; y: number }; onClose: () => void }) {
  const tabs = L.docTabs(group)
  const others = tabs.filter((d) => !L.sameDoc(d, doc))
  const right = L.docsRightOf(group, doc)
  const alone = tabs.length === 1 && !group.chats.length && !group.terms.length
  const elsewhere = groups.filter((g) => g.id !== group.id)
  return (
    <Menu
      anchor={null}
      at={at}
      onClose={onClose}
      items={[
        { label: 'Close', onClick: () => closeGroupDoc(leafId, group.id, doc) },
        ...(others.length ? [{ label: 'Close others', onClick: () => closeGroupDocs(leafId, group.id, others) }] : []),
        ...(right.length ? [{ label: 'Close tabs to the right', onClick: () => closeGroupDocs(leafId, group.id, right) }] : []),
        { label: 'Close all tabs', onClick: () => closeGroupDocs(leafId, group.id, tabs) },
        ...(alone
          ? []
          : [
              { kind: 'sep' as const },
              { label: 'Split right', icon: <IconSplitRight />, onClick: () => moveDocTab(leafId, group.id, doc, group.id, 'right') },
              { label: 'Split down', icon: <IconSplitDown />, onClick: () => moveDocTab(leafId, group.id, doc, group.id, 'bottom') }
            ]),
        ...(elsewhere.length === 1 ? [{ label: 'Move to the other pane', onClick: () => moveDocTab(leafId, group.id, doc, elsewhere[0].id) }] : []),
        // A plan tab's path is the chat id, not a file path.
        ...(doc.kind === 'plan' ? [] : [{ kind: 'sep' as const }, { label: doc.kind === 'artifact' ? 'Copy link' : 'Copy path', onClick: () => void navigator.clipboard.writeText(doc.path) }])
      ]}
    />
  )
}

async function openInDesktop(chatId: string) {
  try {
    useStore.getState().upsertChat(await window.api.openInDesktop(chatId))
  } catch (e) {
    reportError(e)
  }
}

async function continueOnPhone(chatId: string) {
  try {
    useStore.getState().upsertChat(await window.api.continueOnPhone(chatId))
  } catch (e) {
    reportError(e)
  }
}

export function MenuItem(p: { label: string; title?: string; danger?: boolean; hint?: string; icon?: ReactNode; onClick: () => void }) {
  return (
    <button onClick={p.onClick} title={p.title} className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-hover ${p.danger ? 'text-del' : ''}`}>
      {p.icon && <span className="text-muted">{p.icon}</span>}
      <span className="flex-1">{p.label}</span>
      {p.hint && <span className="text-[11px] text-faint">{keyLabel(p.hint)}</span>}
    </button>
  )
}

/** Building (your branch: the agent commits and pushes) or Reviewing (someone else's PR: comments go to your GitHub review). */
function ModeSwitch({ ws }: { ws: Workspace }) {
  const review = usePrReview(ws)
  const { mode, set } = useWorkspaceMode(ws)
  const theirs = !!review && review.pr.state === 'OPEN' && isTheirs(review.info)
  const seg = (m: WsMode, label: string, icon: ReactNode, tip: string) => (
    <button
      title={tip}
      onClick={() => set(m)}
      className={`flex items-center gap-1 rounded-[5px] px-2 py-[1px] ${mode === m ? (m === 'review' ? 'bg-sky-400/15 text-sky-400' : 'bg-raised text-fg') : 'text-faint hover:text-fg'}`}
    >
      {icon} {label}
    </button>
  )
  return (
    <span className="no-drag flex shrink-0 items-center gap-2 text-[12px]">
      <span className="flex items-center rounded-md border border-line p-[2px]">
        {seg('build', 'Build', <IconTool width={12} height={12} />, 'Building: the agent edits, commits and pushes. Line comments go to the agent.')}
        {seg('review', 'Review', <IconEye width={12} height={12} />, 'Reviewing: line comments go to your GitHub review, and the agent explains but never pushes.')}
      </span>
      {theirs && (
        <span className="text-muted" title={prOwnerLabel(review.pr, review.info)}>
          {mode === 'build' ? 'on ' : ''}
          {review.info.author}&apos;s PR
        </span>
      )}
    </span>
  )
}

/** An artifact tab: its page title once loaded. */
function ArtifactTabLabel({ url }: { url: string }) {
  const title = useArtifactTitle(url)
  return (
    <>
      <IconArtifact width={12} height={12} className="shrink-0 text-accent" />
      <span className="truncate text-[12px]">{title}</span>
    </>
  )
}
