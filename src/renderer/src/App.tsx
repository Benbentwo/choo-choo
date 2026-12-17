import { lazy, Suspense, useEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { isReviewing } from '@shared/prInbox'
import { useStore, refreshState, refreshStats, scheduleRefreshStats, mayChangeWorktree, addRepository, newWorkspace, newChatTab, closeChatTab, goToNextUnread, addPermission, removePermission, openPalette, loadModelDetails, refreshAddons, refreshPrInbox, applyPrInbox, openPrWorkspace, reviewingPr, loadStack, splitPane, closePane, toggleMaximize, focusDir, openWorkspaceBeside, openArtifact, reportError, toggleRightExpanded, isRightOpen, setRightOpen } from './store'
import { Sidebar } from './components/Sidebar'
import { Panes } from './components/Panes'
import { OrchestratorPanel, RightPanel } from './components/RightPanel'
import { Home } from './components/Home'
import { ContinueWorkPage, QueueDialog } from './components/ContinueWork'
import { TitleTips } from './components/Tip'
import { WhatsNewHost } from './components/WhatsNewCard'
import { ErrorBoundary } from './components/ErrorBoundary'
import { useAppearance } from './appearance'
import { useShareRefresh } from './components/ShareModals'
import { IconCollapse } from './icons'
import { appendDraft } from './components/Composer'
import { keyLabel } from './keys'
import { toggleTerminal } from './components/PaneToggle'
import { playSound } from './sounds'
import { useAllDraftDiscussions } from './review'

const PrInboxPage = lazy(() => import('./components/PrInbox').then((m) => ({ default: m.PrInboxPage })))
const AutomationsPage = lazy(() => import('./components/Automations').then((m) => ({ default: m.AutomationsPage })))
const UsagePage = lazy(() => import('./components/UsagePage').then((m) => ({ default: m.UsagePage })))
const NewWorkspace = lazy(() => import('./components/NewWorkspace').then((m) => ({ default: m.NewWorkspace })))
const Modals = lazy(() => import('./components/Modals').then((m) => ({ default: m.Modals })))
const ThemeEditor = lazy(() => import('./components/ThemeEditor').then((m) => ({ default: m.ThemeEditor })))
const AddPrDialog = lazy(() => import('./components/AddPrDialog').then((m) => ({ default: m.AddPrDialog })))

const PageFallback = <div className="flex flex-1 items-center justify-center text-[12px] text-faint">Loading…</div>

export function App() {
  const {
    ws,
    rightWs,
    rightOpen,
    rightExpanded,
    panesShown,
    hasLayout,
    sidebarOpen,
    prsPage,
    automationsPage,
    experimentalProjects,
    continuePage,
    usagePage,
    draftRepo,
    modal,
    themeEditor,
    hasAddPrTarget,
    error,
    repoCount,
    reviewingHere
  } = useStore(
    useShallow((s) => {
      const ws = s.workspaces.find((w) => w.id === s.selectedWs && !w.archived) ?? null
      const rightWs = s.workspaces.find((w) => w.id === s.rightWs && !w.archived) ?? null
      return {
        ws,
        rightWs,
        rightOpen: !!rightWs && isRightOpen(s, rightWs),
        rightExpanded: s.rightExpanded,
        panesShown: s.panesShown,
        hasLayout: !!s.layout,
        sidebarOpen: s.sidebarOpen,
        prsPage: s.prsPage,
        automationsPage: s.automationsPage,
        experimentalProjects: !!s.settings.experimentalProjects,
        continuePage: s.continuePage,
        usagePage: s.usagePage,
        draftRepo: s.draftRepo,
        modal: s.modal,
        themeEditor: s.themeEditor,
        hasAddPrTarget: !!s.addPrTarget,
        error: s.error,
        repoCount: s.repos.length,
        reviewingHere: s.prInbox?.prs.find((p) => !!ws && p.workspaceId === ws.id && isReviewing(p))
      }
    })
  )
  useAppearance()
  useAllDraftDiscussions()
  useShareRefresh(ws)
  const expanded = rightExpanded && rightOpen && panesShown && hasLayout

  // Esc puts an expanded right panel back, unless something else (a modal, a text field) wants it.
  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || useStore.getState().modal) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest('.xterm'))) return
      toggleRightExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  // Opening a workspace on a PR you review: it's looked at, and GitHub gets a fresh look.
  useEffect(() => {
    if (reviewingHere) reviewingPr(reviewingHere)
  }, [ws?.id, !!reviewingHere])

  // A project added later may pin add-ons too.
  useEffect(() => {
    if (repoCount) void refreshAddons()
  }, [repoCount])

  useEffect(() => {
    void window.api.pendingPermissions().then((list) => list.forEach(addPermission))
    void loadModelDetails()
    void refreshAddons()
    // The PRs count in the sidebar stays current in the background: the main process checks GitHub
    // on the Settings › Reviews interval and sends the list; the PRs page reloads more often.
    void refreshPrInbox()
    const offInbox = window.api.onPrInbox(applyPrInbox)
    const offReviewOpen = window.api.onReviewOpen((pr) => void openPrWorkspace(pr).catch(reportError))
    const offAddons = window.api.onAddonsChanged(() => void refreshAddons())
    // A dev add-on reloads quietly when its files change. Only a reload that broke it is worth interrupting for.
    const offReloaded = window.api.onAddonReloaded((r) => {
      if (r.errors.length) reportError(new Error(`${r.name} didn't reload: ${r.errors.join('; ')}`))
      else if (r.state === 'review') reportError(new Error(`${r.name} now asks for new permissions. Review them in Settings › Add-ons to turn it back on.`))
    })
    void refreshState().then(() => {
      for (const w of useStore.getState().workspaces) if (!w.archived) void refreshStats(w.id)
    })
    const offChat = window.api.onChatEvent((e) => {
      const st = useStore.getState()
      if (e.item) st.upsertItem(e.chatId, e.item)
      if (e.permission) addPermission(e.permission)
      if (e.permissionDone) removePermission(e.permissionDone)
      if (e.tasks) st.set({ tasks: { ...st.tasks, [e.chatId]: e.tasks } })
      if (e.compacting !== undefined) {
        const { [e.chatId]: _, ...rest } = st.compacting
        st.set({ compacting: e.compacting === null ? rest : { ...rest, [e.chatId]: e.compacting } })
      }
      if (e.draft) appendDraft(e.chatId, e.draft)
      if (e.chat) {
        st.upsertChat(e.chat)
        if (e.chat.status !== 'running') scheduleRefreshStats(e.chat.workspaceId, 100)
      }
      if (e.item?.kind === 'tool' && e.item.result !== undefined && mayChangeWorktree(e.item.name)) {
        const chat = st.chats.find((c) => c.id === e.chatId)
        if (chat) scheduleRefreshStats(chat.workspaceId)
      }
    })
    const offMenu = window.api.onMenu((action) => {
      const st = useStore.getState()
      const cur = st.selectedWs
      const curWs = st.workspaces.find((w) => w.id === cur)
      switch (action) {
        case 'add-repo':
          return void addRepository()
        case 'search':
          return openPalette('all')
        case 'file-picker':
          return openPalette('files')
        case 'search-files':
          return openPalette('grep')
        case 'settings':
          return st.set({ modal: 'settings' })
        case 'comment-mode':
          return void window.dispatchEvent(new Event('choo:comment-mode'))
        case 'ask-mode':
          return void window.dispatchEvent(new Event('choo:ask-mode'))
        case 'open-share':
          return st.set({ modal: 'open-share' })
        case 'new-workspace':
          if (curWs) newWorkspace(curWs.repoId)
          return
        case 'new-chat':
          if (cur) void newChatTab(cur)
          return
        case 'close-chat':
          if (cur && st.activeChat[cur]) void closeChatTab(st.activeChat[cur])
          return
        case 'next-unread':
          return goToNextUnread()
        case 'back':
          return st.back()
        case 'forward':
          return st.forward()
        case 'toggle-sidebar':
          return st.set({ sidebarOpen: !st.sidebarOpen })
        case 'toggle-right':
          setRightOpen(!isRightOpen(st))
          return st.set({ rightExpanded: false })
        case 'expand-right':
          return toggleRightExpanded()
        case 'toggle-terminal':
          return toggleTerminal()
        case 'split-right':
          return st.panesShown && splitPane('right')
        case 'split-down':
          return st.panesShown && splitPane('bottom')
        case 'close-pane':
          return st.panesShown && closePane()
        case 'maximize-pane':
          return st.panesShown && toggleMaximize()
        case 'focus-left':
        case 'focus-right':
        case 'focus-top':
        case 'focus-bottom':
          return st.panesShown && focusDir(action.slice(6) as 'left' | 'right' | 'top' | 'bottom')
      }
    })
    const offState = window.api.onStateChanged(() => void refreshState())
    const offPr = window.api.onPrChanged((wsId) => {
      const st = useStore.getState()
      st.set({ prVersion: { ...st.prVersion, [wsId]: (st.prVersion[wsId] ?? 0) + 1 } })
    })
    const offStack = window.api.onStackChanged((wsId) => void loadStack(wsId))
    const offLink = window.api.onOpenShareLink((link) => useStore.getState().set({ modal: 'open-share', shareLinkDraft: link }))
    const offNav = window.api.onNavigate(async (wsId, chatId, beside) => {
      // Made a moment ago, as a thread an add-on just started is: load it first, or the pane can't show it.
      if (!useStore.getState().chats.some((c) => c.id === chatId)) await refreshState()
      if (beside) return openWorkspaceBeside(wsId, chatId, beside)
      useStore.getState().setActiveChat(wsId, chatId)
      useStore.getState().selectWorkspace(wsId)
    })
    const offSound = window.api.onAlertSound((sound, wsId) => {
      // Looking right at the workspace already: no need to call you over.
      if (document.hasFocus() && useStore.getState().selectedWs === wsId) return
      playSound(sound)
    })
    const offArtifact = window.api.onArtifactOpen((url, beside) => openArtifact(url, beside ? { beside } : {}))
    const offArtifactSession = window.api.onArtifactSignedIn(() => useStore.getState().set({ artifactSession: useStore.getState().artifactSession + 1 }))
    return () => {
      offSound()
      offArtifact()
      offArtifactSession()
      offStack()
      offInbox()
      offReviewOpen()
      offAddons()
      offReloaded()
      offLink()
      offState()
      offPr()
      offNav()
      offChat()
      offMenu()
    }
  }, [])

  return (
    <div className="flex h-full">
      {sidebarOpen && (
        <ErrorBoundary label="Sidebar">
          <Sidebar />
        </ErrorBoundary>
      )}
      <div className="flex min-w-0 flex-1">
        {panesShown && hasLayout ? (
          <>
            {/* Expanded, the right panel takes the chat area. The panes stay mounted (hidden) so chats keep their place. */}
            {expanded && <ChatStrip />}
            <div className={expanded ? 'hidden' : 'flex min-w-0 flex-1'}>
              <Panes />
            </div>
            {rightOpen && rightWs && (
              <ErrorBoundary label="Side panel" resetKey={rightWs.id}>
                {rightWs.orchestrator ? <OrchestratorPanel ws={rightWs} /> : <RightPanel ws={rightWs} />}
              </ErrorBoundary>
            )}
          </>
        ) : prsPage ? (
          <ErrorBoundary label="PRs page">
            <Suspense fallback={PageFallback}>
              <PrInboxPage />
            </Suspense>
          </ErrorBoundary>
        ) : automationsPage && experimentalProjects ? (
          <ErrorBoundary label="Automations">
            <Suspense fallback={PageFallback}>
              <AutomationsPage />
            </Suspense>
          </ErrorBoundary>
        ) : continuePage ? (
          <ErrorBoundary label="Continue work">
            <ContinueWorkPage />
          </ErrorBoundary>
        ) : usagePage ? (
          <ErrorBoundary label="Usage">
            <Suspense fallback={PageFallback}>
              <UsagePage />
            </Suspense>
          </ErrorBoundary>
        ) : draftRepo ? (
          <ErrorBoundary label="New workspace" resetKey={draftRepo}>
            <Suspense fallback={PageFallback}>
              <NewWorkspace repoId={draftRepo} />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <ErrorBoundary label="Home">
            <Home />
          </ErrorBoundary>
        )}
      </div>
      {modal && (
        <ErrorBoundary label="Dialog" resetKey={modal}>
          <Suspense fallback={null}>
            <Modals />
          </Suspense>
        </ErrorBoundary>
      )}
      {themeEditor && (
        <Suspense fallback={null}>
          <ThemeEditor />
        </Suspense>
      )}
      <WhatsNewHost />
      <QueueDialog />
      {hasAddPrTarget && (
        <Suspense fallback={null}>
          <AddPrDialog />
        </Suspense>
      )}
      <TitleTips />
      {error && (
        <div role="alert" className="anim-toast fixed right-4 bottom-4 z-50 max-w-md rounded-lg border border-del/40 bg-raised px-4 py-3 text-[12px] shadow-xl">
          <div className="mb-1 font-medium text-del">Something went wrong</div>
          <div className="selectable text-muted whitespace-pre-wrap">{error}</div>
          <div className="mt-2 flex items-center gap-3">
            <button className="text-muted hover:text-fg" onClick={() => useStore.getState().set({ error: null })}>
              Dismiss
            </button>
            <button className="text-faint hover:text-fg" onClick={() => void navigator.clipboard.writeText(error)}>
              Copy
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** What's left of the chat while the right panel is expanded: a strip that puts it back. */
function ChatStrip() {
  const { title, sidebarOpen } = useStore(
    useShallow((s) => {
      const chatId = s.selectedWs ? s.activeChat[s.selectedWs] : undefined
      return {
        title: s.chats.find((c) => c.id === chatId)?.title || s.workspaces.find((w) => w.id === s.selectedWs)?.title || 'Chat',
        sidebarOpen: s.sidebarOpen
      }
    })
  )
  return (
    <button
      data-testid="chat-strip"
      title={keyLabel('Back to the chat (⌘⇧E or Esc)')}
      onClick={() => toggleRightExpanded(false)}
      className={`flex w-[34px] shrink-0 flex-col items-center gap-3 border-r border-line bg-bg pb-3 text-muted hover:bg-hover hover:text-fg ${sidebarOpen ? 'pt-3' : 'pt-12'}`}
    >
      <IconCollapse width={13} height={13} />
      <span className="truncate text-[12px] [writing-mode:vertical-rl] rotate-180">{title} · chat</span>
    </button>
  )
}
