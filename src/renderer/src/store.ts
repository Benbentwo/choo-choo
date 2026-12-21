import { create } from 'zustand'
import { toggleHidden } from '@shared/sidebarHidden'
import { readCachedAppearance } from './appearanceCache'
import { actionTarget, type AddonAction, type AddonActionContext, type AddonActionPress, type AddonInfo, type PinStatus, type PinnedAddon } from '@shared/addons'
import { defaultProjectFor, type InboxPr, type PrInbox } from '@shared/prInbox'
import { NO_FILTERS, type PrFilters } from '@shared/prFilters'
import { modelName } from '@shared/models'
import type { Automation, AutomationRun, HeldItem } from '@shared/automations'
import type { QueueItem, QueueTarget, ResetLog, UsageLimitState } from '@shared/continueWork'
import { isTheirs, splitSuggestion, type CommentDest, type PrHeadSync, type PrReviewInfo } from '@shared/prReview'
import type { Interdiff } from '@shared/reviewUpdates'
import * as L from '@shared/layout'
import { diffBase } from '@shared/stack'
import { DEFAULT_SETTINGS, type BackgroundTask, type Effort, type ModelId, type ModelDetails, type WorkspaceSource, type PermissionRequest, type AppState, type Chat, type ChatItem, type DiffStats, type Repo, type RepoGroup, type PrInfo, type PrComment, type SourceOption, type Settings, type Workspace, type Leftover, type StackStatus, type ReviewFinding } from '@shared/types'
import type { DiscussionTurn } from '@shared/draftDiscussion'

export type Doc = L.Doc

/** Something being dragged onto the panes: a workspace, project thread or add-on page from the sidebar, a pane by its header, or a chat, terminal, diff or file tab. */
export type DragItem = { kind: 'ws'; wsId: string } | { kind: 'thread'; wsId: string; chatId: string } | { kind: 'addon'; key: string; viewId: string; repoId?: string } | { kind: 'leaf'; leafId: string } | { kind: 'tab'; leafId: string; tabId: string }
  | { kind: 'doc'; leafId: string; groupId: string; doc: L.Doc }

/** Which list the ⌘K palette opens on. */
export type PaletteMode = 'all' | 'files' | 'grep'

/** `addon:<key>/<viewId>` is a tab an add-on adds beside a workspace. */
export type RightTab = 'stack' | 'artifacts' | 'files' | 'changes' | 'checks' | 'graphs' | 'review' | `addon:${string}`

/** An add-on view open in the center: one from the sidebar's top list, or one under a project. */
export interface AddonPage {
  key: string
  viewId: string
  repoId?: string
}

/** A button press on its way to one of an add-on's views: which frame it is for, and what to tell it. */
export interface AddonPress {
  /** Tells two presses of the same button apart. */
  n: number
  at: number
  key: string
  viewId: string
  repoId?: string
  workspaceId?: string
  press: AddonActionPress
}

interface UI {
  repos: Repo[]
  workspaces: Workspace[]
  chats: Chat[]
  items: Record<string, ChatItem[]>
  stats: Record<string, DiffStats>
  /** Tool calls waiting for the user's OK, per chat. */
  permissions: Record<string, PermissionRequest[]>
  /** Background tasks of each chat's running turn. */
  tasks: Record<string, BackgroundTask[]>
  /** When each chat's running turn started compacting the conversation, while it still is. */
  compacting: Record<string, number>
  /** The focused pane's workspace, when it shows one. */
  selectedWs: string | null
  /** Split panels: how the center is divided (shared/layout.ts). Kept while Home, PRs or a new-workspace composer is shown. */
  layout: L.Layout | null
  /** The workspace the right panel shows: the focused pane's, or the last focused one while an add-on page or empty pane has focus. */
  rightWs: string | null
  /** The panes are showing, rather than Home, the PRs page or a new-workspace composer. */
  panesShown: boolean
  drag: DragItem | null
  /** The saved layout last opened or saved, shown in the layout menu until the panes change shape. */
  layoutName: string | null
  /** Installed add-ons; the ones that are on add views to the sidebar and the right panel. */
  addons: AddonInfo[]
  /** What each project's choo-choo.json asks for. */
  addonPins: PinStatus[]
  /** The focused pane's add-on page, when it shows one. */
  addonPage: AddonPage | null
  addonPress: AddonPress | null
  /** The PRs page is open in the center. */
  prsPage: boolean
  /** The Automations page is open. */
  automationsPage: boolean
  automations: Automation[]
  automationRuns: AutomationRun[]
  /** Items rules are holding until their budget, time or load conditions pass. */
  automationHeld: HeldItem[]
  /** The Up next (Continue work) page is open. */
  continuePage: boolean
  /** The Usage page is open. */
  usagePage: boolean
  continueQueue: QueueItem[]
  /** A sidebar row being added to Up next: the dialog asks what it should do. */
  queueTarget: QueueTarget | null
  /** The project, or project thread, the "Add a pull request" dialog adds to. */
  addPrTarget: { groupId: string; threadId?: string } | null
  usageLimit: UsageLimitState | null
  resetLog: ResetLog[]
  /** Last load of the PRs page's list, and its error. */
  prInbox: PrInbox | null
  /** Temporary filters on the PRs page. In memory only: kept while switching pages, gone after Reset or a restart. */
  prsFilters: PrFilters
  /** Page titles of open Claude artifacts, by link, for their tabs. In memory only. */
  artifactTitles: Record<string, string>
  /** Bumped on claude.ai sign-in or sign-out, so artifact panes reload. */
  artifactSession: number
  prInboxError: string | null
  prInboxLoading: boolean
  activeChat: Record<string, string>
  /** Diff or file open in the center instead of the chat, per workspace. */
  openDoc: Record<string, Doc | null>
  /** File tabs switched to editing, by editKey(workspace, path). Not saved: a restart opens files read-only. */
  editingFiles: Record<string, true>
  /** Comments on diff lines, per workspace: queued for the agent, or drafts in the person's GitHub review. */
  codeComments: Record<string, CodeComment[]>
  /** Unsaved in-progress edits to draft comments, per workspace (draft id -> live text). Kept across tab/file switches and flushed on submit. */
  draftEdits: Record<string, Record<string, string>>
  /** PR review feedback queued in a workspace's composer, sent with the next message. */
  prQueue: Record<string, PrComment[]>
  /** The GitHub review draft being gone through, per workspace: highlighted in the Review tab and the diff. */
  currentDraft: Record<string, string | null>
  /** Bumped on every go-to, so going to the same draft again scrolls back to it. */
  draftNav: number
  droppedDrafts: Record<string, DroppedDraft[]>
  /** Review chats whose findings were turned into GitHub review drafts (once each). */
  draftedReviews: string[]
  /** The workspace's PR with its author, the signed-in gh user and open feedback; loaded by the PR button. */
  prReview: Record<string, { pr: PrInfo; info: PrReviewInfo } | null | undefined>
  /** Bumped when GitHub reports a change to a workspace's PR or checks; PR views reload on it. */
  prVersion: Record<string, number>
  /** Where each worktree stands against its PR's head on GitHub, and how many commits the last automatic update took in. */
  prSync: Record<string, { sync: PrHeadSync | null; updated?: number } | undefined>
  /** Since your review: the interdiff from your last review's commit to the worktree, per workspace. */
  sinceReview: Record<string, Interdiff | null | undefined>
  /** The All changes | Since your review toggle, per workspace; unset follows Settings › Reviews. */
  sinceReviewOn: Record<string, boolean | undefined>
  /** GitHub's per-file Viewed ticks on the workspace's PR, when Settings › Reviews syncs them. */
  prViewed: Record<string, { prId: string; files: Record<string, string> } | null | undefined>
  /** Last stack status per stacked workspace, for the Stack tab, the header switcher and the sidebar. */
  stacks: Record<string, StackStatus | null | undefined>
  /** A Reflect tab open in the workspace: the person's feedback, and whether to archive after. */
  reflects: Record<string, { feedback: string; archiveAfter: boolean } | undefined>
  settings: Settings
  modal: 'settings' | 'palette' | 'create' | 'quickstart' | 'conductor' | 'share' | 'open-share' | 'usage' | 'group' | 'remove-repo' | null
  /** The custom theme's color palette is open beside the app (Settings › Appearance › Build your own). */
  themeEditor: boolean
  /** Project the Remove project dialog is for. */
  removeRepoId: string | null
  leftovers: Leftover[]
  /** Project groups: several repos with one shared orchestrator. */
  groups: RepoGroup[]
  /** The group open in the group editor; null makes a new one. */
  editGroup: string | null
  /** The chat whose usage graphs are open. */
  usageChat: string | null
  paletteMode: PaletteMode
  /** Settings tab to open on. */
  settingsTab: 'general' | 'reviews' | 'projects' | 'continue' | 'usage' | 'agents' | 'prompts' | 'mcp' | 'plugins' | 'addons' | 'integrations' | 'updates' | 'telemetry' | 'appearance'
  recentPaths: string[]
  modelDetails: Partial<Record<ModelId, ModelDetails>>
  /** Repo whose new-workspace composer is open in the center, if any. */
  draftRepo: string | null
  /** What the next new-workspace composer starts from, set by Home's Start workspace on a Slack or Notion mention. Taken once. */
  draftSource: SourceOption | null
  /** A share link to open, from a choo-choo:// URL. */
  shareLinkDraft: string | null
  history: string[]
  historyIndex: number
  sidebarOpen: boolean
  /** A workspace's right panel (Details) is shown. */
  rightOpen: boolean
  /** An orchestrator's right panel (Analytics) is shown. It opens and closes apart from Details, and is remembered across launches. */
  analyticsOpen: boolean
  /** The right panel fills the chat area (⌘⇧E); the chat panes fold into a strip. */
  rightExpanded: boolean
  /** The Threads panel fills a project orchestrator's pane, in place of the chat. */
  threadsExpanded: boolean
  /** Project threads whose title Haiku is coming up with right now. */
  namingChats: Record<string, true>
  bottomOpen: boolean
  /** Per workspace: the person switched between building and reviewing by hand. */
  wsMode: Record<string, 'build' | 'review'>
  rightTab: RightTab
  error: string | null

  hydrate(s: AppState): void
  selectWorkspace(id: string | null, fromHistory?: boolean): void
  back(): void
  forward(): void
  setActiveChat(wsId: string, chatId: string): void
  upsertChat(c: Chat): void
  removeChat(id: string): void
  setItems(chatId: string, items: ChatItem[]): void
  upsertItem(chatId: string, item: ChatItem): void
  setStats(wsId: string, s: DiffStats): void
  set(p: Partial<UI>): void
}

export const useStore = create<UI>((set, get) => ({
  repos: [],
  workspaces: [],
  chats: [],
  items: {},
  stats: {},
  permissions: {},
  tasks: {},
  compacting: {},
  selectedWs: null,
  layout: null,
  rightWs: null,
  panesShown: false,
  drag: null,
  layoutName: null,
  addons: [],
  addonPins: [],
  addonPage: null,
  addonPress: null,
  prsPage: false,
  automationsPage: false, continuePage: false, usagePage: false,
  automations: [],
  continueQueue: [],
  queueTarget: null,
  addPrTarget: null,
  usageLimit: null,
  resetLog: [],
  automationRuns: [],
  automationHeld: [],
  prInbox: readInboxCache(),
  prsFilters: NO_FILTERS,
  artifactTitles: {},
  artifactSession: 0,
  prInboxError: null,
  prInboxLoading: false,
  activeChat: {},
  openDoc: {},
  codeComments: loadCodeComments(),
  draftEdits: {},
  prQueue: loadPrQueue(),
  currentDraft: {},
  draftNav: 0,
  droppedDrafts: loadDropped(),
  draftedReviews: loadDraftedReviews(),
  prReview: {},
  prVersion: {},
  prSync: {},
  sinceReview: {},
  sinceReviewOn: loadSinceReviewOn(),
  prViewed: {},
  stacks: {},
  reflects: {},
  settings: { ...DEFAULT_SETTINGS, ...readCachedAppearance() },
  modal: null,
  themeEditor: false,
  groups: [],
  editGroup: null,
  usageChat: null,
  paletteMode: 'all',
  settingsTab: 'general',
  recentPaths: [],
  removeRepoId: null,
  leftovers: [],
  modelDetails: {},
  draftRepo: null,
  draftSource: null,
  shareLinkDraft: null,
  history: [],
  historyIndex: -1,
  sidebarOpen: true,
  rightOpen: true,
  analyticsOpen: (() => { try { return localStorage.getItem('analytics-panel') !== 'closed' } catch { return true } })(),
  rightExpanded: false,
  threadsExpanded: false,
  namingChats: {},
  bottomOpen: true,
  wsMode: (() => { try { return JSON.parse(localStorage.getItem('wsMode') ?? '{}') } catch { return {} } })(),
  rightTab: 'changes',
  editingFiles: {},
  error: null,

  hydrate: (s) => {
    // A workspace whose diff base moved (its PR was retargeted, or it switched stack layer) needs new stats.
    const before = new Map(get().workspaces.map((w) => [w.id, diffBase(w)]))
    for (const w of s.workspaces) if (before.has(w.id) && before.get(w.id) !== diffBase(w) && !w.archived) void refreshStats(w.id)
    set({ repos: s.repos, workspaces: s.workspaces, chats: s.chats, settings: s.settings, recentPaths: s.recentPaths ?? [], groups: s.groups ?? [], leftovers: s.leftovers ?? [], automations: s.automations ?? [], automationRuns: s.automationRuns ?? [], automationHeld: s.automationHeld ?? [], continueQueue: s.continueQueue ?? [], usageLimit: s.usageLimit ?? null, resetLog: s.resetLog ?? [] })
    if (!layoutLoaded) {
      layoutLoaded = true
      const saved = L.isLayout(s.settings.layout) ? s.settings.layout : null
      const l = L.prune(saved, liveOf(get()))
      if (l) return applyLayout(l, { save: false })
    }
    reconcileLayout()
  },
  selectWorkspace: (id, fromHistory) => {
    if (!id) return set({ selectedWs: null, draftRepo: null, addonPage: null, prsPage: false, automationsPage: false, continuePage: false, usagePage: false, panesShown: false })
    showView(viewFor(id))
    if (fromHistory) return
    const { history, historyIndex } = get()
    const h = [...history.slice(0, historyIndex + 1), id].slice(-50)
    set({ history: h, historyIndex: h.length - 1 })
  },
  back: () => {
    const { history, historyIndex } = get()
    if (historyIndex > 0) {
      set({ historyIndex: historyIndex - 1 })
      showView(viewFor(history[historyIndex - 1]))
    }
  },
  forward: () => {
    const { history, historyIndex } = get()
    if (historyIndex < history.length - 1) {
      set({ historyIndex: historyIndex + 1 })
      showView(viewFor(history[historyIndex + 1]))
    }
  },
  setActiveChat: (wsId, chatId) => {
    const l = get().layout
    const leaf = l && L.leafOfWorkspace(l, wsId)
    if (!l || !leaf || leaf.view.kind !== 'workspace') {
      // Off screen: also point its remembered split at this chat, or showing the workspace next
      // (viewFor) would bring back the chat that was open when it left the screen.
      const cached = innerCache[wsId]
      if (cached) {
        const view = L.focusChat(L.syncWorkspace({ kind: 'workspace', wsId, ...cached }, chatsOf(get(), wsId)), chatId)
        innerCache[wsId] = { inner: view.inner, focusGroup: view.focusGroup, docGroup: view.docGroup }
      }
      return set((s) => ({ activeChat: { ...s.activeChat, [wsId]: chatId }, openDoc: { ...s.openDoc, [wsId]: null } }))
    }
    const view = L.focusChat(L.syncWorkspace(leaf.view, chatsOf(get(), wsId)), chatId)
    applyLayout(L.updateLeaf(l, leaf.id, (x) => ({ ...x, view })), { show: false })
  },
  upsertChat: (c) => {
    set((s) => {
      const i = s.chats.findIndex((x) => x.id === c.id)
      const chats = [...s.chats]
      if (i >= 0) chats[i] = c
      else chats.push(c)
      return { chats }
    })
    if (!layoutHasChat(get().layout, c)) reconcileLayout()
  },
  removeChat: (id) => {
    set((s) => ({ chats: s.chats.filter((c) => c.id !== id) }))
    reconcileLayout()
  },
  setItems: (chatId, items) => set((s) => ({ items: { ...s.items, [chatId]: items } })),
  upsertItem: (chatId, item) =>
    set((s) => {
      const list = [...(s.items[chatId] ?? [])]
      const i = list.findIndex((x) => x.id === item.id)
      if (i >= 0) list[i] = item
      else list.push(item)
      return { items: { ...s.items, [chatId]: list } }
    }),
  setStats: (wsId, st) =>
    set((s) => {
      const prev = s.stats[wsId]
      if (prev && prev.additions === st.additions && prev.deletions === st.deletions && prev.files === st.files) return s
      return { stats: { ...s.stats, [wsId]: st } }
    }),
  set: (p) => set(p)
}))

// ---------- split panels ----------

let layoutLoaded = false
/** The last inner split of each workspace that left the screen, so showing it again restores its groups. */
const innerCache: Record<string, { inner: L.GNode; focusGroup: string; docGroup?: string }> = {}

type St = ReturnType<typeof useStore.getState>
const chatsOf = (st: St, wsId: string) => st.chats.filter((c) => c.workspaceId === wsId).map((c) => c.id)
const liveOf = (st: St) => ({ workspaces: new Set(st.workspaces.filter((w) => !w.archived).map((w) => w.id)), chatsOf: (id: string) => chatsOf(st, id) })

function layoutHasChat(l: L.Layout | null, c: Chat): boolean {
  const leaf = l && L.leafOfWorkspace(l, c.workspaceId)
  return !leaf || leaf.view.kind !== 'workspace' || !!L.groupOf(leaf.view.inner, c.id)
}

/** A pane view for a workspace: its last split if it had one, else one group on its active chat. */
export function viewFor(wsId: string): L.PaneView {
  const st = useStore.getState()
  const chats = chatsOf(st, wsId)
  const cached = innerCache[wsId]
  if (cached) return L.syncWorkspace({ kind: 'workspace', wsId, ...cached }, chats)
  return L.workspaceView(wsId, chats, st.activeChat[wsId])
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
function saveLayoutSoon(layout: L.Layout | null) {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void window.api.saveSettings({ layout }).catch(() => {}), 400)
}

/**
 * Sets the layout and everything read from it: the focused pane's workspace or page, and each
 * shown workspace's active chat and open doc (from its focused group), which older code reads.
 */
export function applyLayout(next: L.Layout | null, opts: { show?: boolean; save?: boolean } = {}) {
  const st = useStore.getState()
  const prev = st.layout
  if (prev) {
    // Remember the splits of workspaces leaving the screen.
    const still = new Set(next ? L.leaves(next).flatMap((l) => (l.view.kind === 'workspace' ? [l.view.wsId] : [])) : [])
    for (const l of L.leaves(prev)) if (l.view.kind === 'workspace' && !still.has(l.view.wsId)) innerCache[l.view.wsId] = { inner: l.view.inner, focusGroup: l.view.focusGroup, docGroup: l.view.docGroup }
  }
  const patch: Partial<St> = { layout: next }
  if (!next) Object.assign(patch, { selectedWs: null, rightWs: null, addonPage: null, panesShown: false })
  else {
    const f = L.focusedLeaf(next)
    patch.selectedWs = f.view.kind === 'workspace' ? f.view.wsId : null
    // Keep the right panel on the last workspace while a page or empty pane has focus, so it doesn't jump in and out.
    const firstWs = L.leaves(next).find((x) => x.view.kind === 'workspace')?.view
    patch.rightWs = patch.selectedWs ?? (st.rightWs && L.leafOfWorkspace(next, st.rightWs) ? st.rightWs : firstWs?.kind === 'workspace' ? firstWs.wsId : null)
    patch.addonPage = f.view.kind === 'addon' ? { key: f.view.key, viewId: f.view.viewId, repoId: f.view.repoId } : null
    const activeChat = { ...st.activeChat }
    const openDoc = { ...st.openDoc }
    for (const l of L.leaves(next)) {
      if (l.view.kind !== 'workspace') continue
      const g = (L.findNode(l.view.inner, l.view.focusGroup) as L.Group | null) ?? L.leavesOf(l.view.inner)[0]
      if (g.active && g.chats.includes(g.active)) activeChat[l.view.wsId] = g.active
      openDoc[l.view.wsId] = g.doc
    }
    Object.assign(patch, { activeChat, openDoc })
    if (opts.show !== false) Object.assign(patch, { panesShown: true, draftRepo: null, prsPage: false, automationsPage: false, continuePage: false, usagePage: false })
  }
  st.set(patch)
  if (opts.save !== false) saveLayoutSoon(next)
}

/** Shows a workspace or page in the focused pane, or `side` of it in a new pane. */
export function showView(view: L.PaneView, side?: L.Side) {
  applyLayout(L.show(useStore.getState().layout, view, side))
}

/**
 * Shows a project thread: its project's orchestrator workspace (`wsId`) on that chat, in the focused
 * pane or `side` of it. If a pane already shows the project, that pane switches to the thread.
 */
export function showThread(wsId: string, chatId: string, side?: L.Side) {
  pointAtThread(wsId, chatId)
  showView(viewFor(wsId), side)
}

/** Selects the thread before its pane opens, and puts an expanded Threads panel away so the chat shows. */
function pointAtThread(wsId: string, chatId: string) {
  useStore.getState().setActiveChat(wsId, chatId)
  useStore.getState().set({ threadsExpanded: false })
}

/** Keeps the panes in step after workspaces or chats change. */
function reconcileLayout() {
  const st = useStore.getState()
  if (!st.layout) return
  const next = L.prune(st.layout, liveOf(st))
  if (next !== st.layout) applyLayout(next, { show: st.panesShown })
}

const cur = () => useStore.getState().layout

export function focusLeaf(leafId: string) {
  const l = cur()
  if (l && l.focus !== leafId) applyLayout({ ...l, focus: leafId }, { save: false })
}

export function focusDir(dir: L.Side) {
  const l = cur()
  const id = l && L.neighbor(l, dir)
  if (id) focusLeaf(id)
}

export function splitPane(side: L.Side) {
  const l = cur()
  if (!l) return
  applyLayout(L.splitFocused(l, side))
}

export function closePane(leafId?: string) {
  const l = cur()
  if (!l) return
  applyLayout(L.closeLeaf(l, leafId ?? l.focus))
}

export function toggleMaximize(leafId?: string) {
  const l = cur()
  if (!l || L.leaves(l).length < 2) return
  const id = leafId ?? l.focus
  applyLayout({ ...l, focus: id, maximized: l.maximized === id ? null : id })
}

export function setPaneSizes(splitId: string, sizes: number[], save = true) {
  const l = cur()
  if (l) applyLayout({ ...l, root: L.setSizes(l.root, splitId, sizes) }, { save })
}

/** A workspace, thread, page or pane was dropped on a pane: in the middle replaces (or swaps), on an edge splits. */
export function dropOnLeaf(item: DragItem, targetId: string, side?: L.Side) {
  // Before reading the layout: this changes it when the thread's project is already in a pane.
  if (item.kind === 'thread') pointAtThread(item.wsId, item.chatId)
  const l = cur()
  if (!l) return
  if (item.kind === 'leaf') return applyLayout(L.moveLeaf(l, item.leafId, targetId, side))
  if (item.kind === 'ws' || item.kind === 'thread') return applyLayout(L.dropView(l, viewFor(item.wsId), targetId, side))
  if (item.kind === 'addon') return applyLayout(L.dropView(l, { kind: 'addon', key: item.key, viewId: item.viewId, repoId: item.repoId }, targetId, side))
}

function updateWorkspaceView(leafId: string, fn: (v: Extract<L.PaneView, { kind: 'workspace' }>) => Extract<L.PaneView, { kind: 'workspace' }>, opts?: { save?: boolean }) {
  const l = cur()
  const leaf = l && (L.findNode(l.root, leafId) as L.Leaf | null)
  if (!l || !leaf || leaf.view.kind !== 'workspace') return
  const view = fn(leaf.view)
  if (view !== leaf.view) applyLayout(L.updateLeaf(l, leafId, (x) => ({ ...x, view })), { show: false, ...opts })
}

/** A chat or terminal tab dropped on a group of its own workspace: in the middle moves it there, on an edge splits it out. */
export function dropTab(leafId: string, tabId: string, groupId: string, side?: L.Side) {
  updateWorkspaceView(leafId, (v) => {
    const r = L.moveTab(v.inner, tabId, groupId, side)
    return r.inner === v.inner ? v : { ...v, inner: r.inner, focusGroup: r.group }
  })
  focusLeaf(leafId)
}

export function setGroupSizes(leafId: string, splitId: string, sizes: number[], save = true) {
  updateWorkspaceView(leafId, (v) => ({ ...v, inner: L.setSizes(v.inner, splitId, sizes) }), { save })
}

export function focusGroup(leafId: string, groupId: string) {
  const l = cur()
  const leaf = l && (L.findNode(l.root, leafId) as L.Leaf | null)
  if (!l || !leaf) return
  if (leaf.view.kind === 'workspace') updateWorkspaceView(leafId, (v) => L.focusGroupIn(v, groupId), { save: false })
  focusLeaf(leafId)
}

/** Picks a chat or terminal tab in a group. Open diff and file tabs stay open behind it. */
export function setGroupActive(leafId: string, groupId: string, tabId: string) {
  updateWorkspaceView(leafId, (v) => ({ ...v, focusGroup: groupId, inner: L.mapNode(v.inner, groupId, (g) => ({ ...L.showDoc(g as L.Group, null), active: tabId })) }))
}

/** Shows a diff, file or Reflect in a group (opening its tab), or null to go back to the chat. */
export function setGroupDoc(leafId: string, groupId: string, doc: Doc | null) {
  updateGroup(leafId, groupId, (g) => L.showDoc(g, doc))
  // A group showing a file is where files open next.
  if (doc && doc.kind !== 'reflect') updateWorkspaceView(leafId, (v) => (L.findNode(v.inner, groupId) && v.docGroup !== groupId ? { ...v, docGroup: groupId } : v))
}

/** Closes several diff or file tabs of a group: the others, the ones to the right, or all of them. */
export function closeGroupDocs(leafId: string, groupId: string, docs: Doc[]) {
  if (docs.length) updateGroup(leafId, groupId, (g) => L.closeDocs(g, docs))
}

/** A diff or file tab dropped on a group of its own workspace: in the middle moves it there, on an edge splits it out. */
export function moveDocTab(leafId: string, fromGroup: string, doc: Doc, groupId: string, side?: L.Side) {
  updateWorkspaceView(leafId, (v) => {
    const r = L.moveDoc(v.inner, fromGroup, doc, groupId, side)
    return r.inner === v.inner ? v : { ...v, inner: r.inner, focusGroup: r.group, docGroup: r.group }
  })
  focusLeaf(leafId)
}

/** Closes one diff or file tab of a group. */
export function closeGroupDoc(leafId: string, groupId: string, doc: Doc) {
  updateGroup(leafId, groupId, (g) => L.closeDoc(g, doc))
}

function updateGroup(leafId: string, groupId: string, fn: (g: L.Group) => L.Group) {
  updateWorkspaceView(leafId, (v) => {
    let inner = L.mapNode(v.inner, groupId, (g) => fn(g as L.Group))
    const g = L.findNode(inner, groupId) as L.Group
    // A group that only held files goes away when its last file closes.
    if (!L.hasDocs(g) && !g.chats.length && !g.terms.length && L.leavesOf(inner).length > 1) inner = L.removeNode(inner, groupId) ?? inner
    const focus = L.findNode(inner, v.focusGroup) ? v.focusGroup : L.leavesOf(inner)[0].id
    return { ...v, inner, focusGroup: focus }
  })
}

/** Opens the group's open diff or file in a new group beside it. */
export function splitDocOut(leafId: string, groupId: string, side: L.Side) {
  updateWorkspaceView(leafId, (v) => {
    const g = L.findNode(v.inner, groupId) as L.Group | null
    if (!g?.doc) return v
    const ng: L.Group = L.showDoc(L.newGroup(), g.doc)
    const doc = g.doc
    let inner = L.mapNode(v.inner, groupId, (x) => (doc.kind === 'reflect' ? { ...(x as L.Group), doc: null } : L.closeDoc(x as L.Group, doc)))
    inner = L.insertBeside(inner, groupId, side, ng)
    return { ...v, inner, focusGroup: ng.id, docGroup: ng.id }
  })
}

export function mergeGroups(leafId: string) {
  updateWorkspaceView(leafId, (v) => {
    const g = L.mergeGroups(v.inner)
    return { ...v, inner: g, focusGroup: g.id }
  })
}

let termSeq = 0
/** Opens a terminal of the workspace as a tab in the focused group. */
export function addTerminalTab(leafId: string) {
  updateWorkspaceView(leafId, (v) => {
    const g = (L.findNode(v.inner, v.focusGroup) as L.Group | null) ?? L.leavesOf(v.inner)[0]
    const id = `${v.wsId}:pane-term-${Date.now().toString(36)}${termSeq++}`
    return { ...v, focusGroup: g.id, inner: L.mapNode(v.inner, g.id, (x) => ({ ...L.showDoc(x as L.Group, null), terms: [...(x as L.Group).terms, id], active: id })) }
  })
}

export function closeTerminalTab(leafId: string, termId: string) {
  window.api.ptyKill(termId)
  updateWorkspaceView(leafId, (v) => {
    const g = L.groupOf(v.inner, termId)
    if (!g) return v
    const terms = g.terms.filter((t) => t !== termId)
    let inner = L.mapNode(v.inner, g.id, (x) => ({ ...(x as L.Group), terms, active: g.active === termId ? (g.chats[0] ?? terms[0] ?? null) : g.active }))
    if (!g.chats.length && !terms.length && !L.hasDocs(g) && L.leavesOf(inner).length > 1) inner = L.removeNode(inner, g.id) ?? inner
    const focus = L.findNode(inner, v.focusGroup) ? v.focusGroup : L.leavesOf(inner)[0].id
    return { ...v, inner, focusGroup: focus }
  })
}

export function unsplitPanes() {
  const l = cur()
  if (l) applyLayout(L.unsplit(l))
}

export function applyPreset(preset: L.Preset) {
  const l = cur()
  if (l) applyLayout(L.applyPreset(l, preset))
}

export function saveLayoutAs(name: string) {
  const st = useStore.getState()
  if (!st.layout || !name.trim()) return
  const list = (st.settings.savedLayouts ?? []).filter((x) => x.name !== name.trim())
  const savedLayouts = [...list, { name: name.trim(), layout: st.layout }]
  st.set({ settings: { ...st.settings, savedLayouts }, layoutName: name.trim() })
  void window.api.saveSettings({ savedLayouts }).catch(reportError)
}

export function deleteSavedLayout(name: string) {
  const st = useStore.getState()
  const savedLayouts = (st.settings.savedLayouts ?? []).filter((x) => x.name !== name)
  st.set({ settings: { ...st.settings, savedLayouts }, ...(st.layoutName === name ? { layoutName: null } : {}) })
  void window.api.saveSettings({ savedLayouts }).catch(reportError)
}

/** Switches to a saved layout. Panes of workspaces that are gone close. */
export function openSavedLayout(name: string) {
  const st = useStore.getState()
  const saved = st.settings.savedLayouts?.find((x) => x.name === name)
  if (!saved || !L.isLayout(saved.layout)) return
  const l = L.prune(saved.layout, liveOf(st))
  if (!l) return reportError(new Error(`The workspaces in "${name}" are all archived.`))
  applyLayout(l)
  useStore.getState().set({ layoutName: name })
}

/** An add-on page asked to show a workspace next to itself. Falls back to the focused pane when the page isn't open. */
export function openWorkspaceBeside(wsId: string, chatId: string, beside: { key: string; viewId: string; repoId?: string }) {
  const l = cur()
  const page = l && L.leafOfAddon(l, beside.key, beside.viewId, beside.repoId)
  const st = useStore.getState()
  if (!l || !page) {
    st.setActiveChat(wsId, chatId)
    return st.selectWorkspace(wsId)
  }
  applyLayout(L.openBeside(l, page.id, viewFor(wsId)))
  useStore.getState().setActiveChat(wsId, chatId)
}

export async function refreshState() {
  useStore.getState().hydrate(await window.api.getState())
}

const statsInFlight = new Map<string, Promise<void>>()
const statsTimers = new Map<string, ReturnType<typeof setTimeout>>()

/** Tools that only read files/search/communicate and never change git diff stats. */
const READ_ONLY_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'WebFetch', 'WebSearch', 'TodoRead', 'TodoWrite', 'AskUserQuestion', 'Advisor', 'EnterPlanMode', 'ExitPlanMode', 'ListMcpResourcesTool', 'ReadMcpResourceTool'])

export function mayChangeWorktree(toolName: string): boolean {
  return !READ_ONLY_TOOLS.has(toolName)
}

export async function refreshStats(wsId: string) {
  const existing = statsInFlight.get(wsId)
  if (existing) return existing
  const run = (async () => {
    try {
      useStore.getState().setStats(wsId, await window.api.getDiffStats(wsId))
    } catch {
      /* worktree may be gone */
    } finally {
      statsInFlight.delete(wsId)
    }
  })()
  statsInFlight.set(wsId, run)
  return run
}

/** Coalesces rapid diff-stat refreshes (e.g. bursts of tool calls) per workspace. */
export function scheduleRefreshStats(wsId: string, delayMs = 350) {
  const prev = statsTimers.get(wsId)
  if (prev !== undefined) clearTimeout(prev)
  statsTimers.set(
    wsId,
    setTimeout(() => {
      statsTimers.delete(wsId)
      void refreshStats(wsId)
    }, delayMs)
  )
}

export function reportError(e: unknown) {
  const msg = e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
  useStore.getState().set({ error: msg })
}

/** Opens the new-workspace composer for a repo. The worktree is created when the person presses Create. */
export function newWorkspace(repoId: string) {
  useStore.getState().set({ selectedWs: null, draftRepo: repoId, addonPage: null, prsPage: false, automationsPage: false, continuePage: false, usagePage: false, panesShown: false })
}

/**
 * Shows a live Claude artifact (docs/prd/artifacts.md). A link in a chat opens as a tab in that
 * chat's workspace, like a file. From an add-on page with `beside`, it opens in a pane next to the
 * page. Anywhere else it joins the focused workspace's tabs, or gets a pane of its own.
 */
export function openArtifact(url: string, opts: { wsId?: string; beside?: { key: string; viewId: string; repoId?: string } } = {}) {
  const l = cur()
  if (opts.beside) {
    const page = l && L.leafOfAddon(l, opts.beside.key, opts.beside.viewId, opts.beside.repoId)
    if (l && page) return applyLayout(L.openBeside(l, page.id, { kind: 'artifact', url }))
  }
  const st = useStore.getState()
  const wsId = opts.wsId ?? (st.panesShown && l ? (L.focusedLeaf(l).view as { wsId?: string }).wsId : undefined)
  if (wsId && st.workspaces.some((w) => w.id === wsId)) {
    if (!st.panesShown || !(l && L.leafOfWorkspace(l, wsId))) st.selectWorkspace(wsId)
    return openDoc(wsId, { kind: 'artifact', path: url })
  }
  showView({ kind: 'artifact', url }, st.panesShown && l ? 'right' : undefined)
}

/** Shows an add-on's view in the center. */
export function openAddonPage(page: AddonPage, side?: L.Side) {
  showView({ kind: 'addon', key: page.key, viewId: page.viewId, ...(page.repoId ? { repoId: page.repoId } : {}) }, side)
}

let presses = 0

/**
 * A button an add-on put in the app was pressed. Opens the view the button names and hands it the
 * press, or passes the press to the add-on's background page when the button names no view.
 */
export function runAddonAction(addon: AddonInfo, action: AddonAction, ctx: AddonActionContext) {
  const target = addon.manifest && actionTarget(addon.manifest, action, ctx)
  if (!target) return
  if (target.to === 'background') return void window.api.addonAction(addon.key, action.id, ctx).catch(reportError)
  const st = useStore.getState()
  const addonPress: AddonPress = { n: ++presses, at: Date.now(), key: addon.key, viewId: target.viewId, repoId: target.repoId, press: { id: action.id, place: action.place, ...ctx } }
  if (target.to === 'page') {
    st.set({ addonPress })
    return openAddonPage({ key: addon.key, viewId: target.viewId, repoId: target.repoId })
  }
  if (st.selectedWs !== target.workspaceId) st.selectWorkspace(target.workspaceId)
  st.set({ rightOpen: true, rightTab: `addon:${addon.key}/${target.viewId}`, addonPress: { ...addonPress, workspaceId: target.workspaceId } })
}

/** Shows the PRs page in the center and reloads its list. */
export function openPrsPage() {
  useStore.getState().set({ selectedWs: null, draftRepo: null, addonPage: null, prsPage: true, automationsPage: false, continuePage: false, usagePage: false, panesShown: false })
  void refreshPrInbox()
}

/** Opens the Automations page. */
export function openContinuePage() {
  useStore.getState().set({ selectedWs: null, draftRepo: null, addonPage: null, prsPage: false, automationsPage: false, continuePage: true, usagePage: false, panesShown: false })
}

/** Opens the Usage page: plan usage history. */
export function openUsagePage() {
  useStore.getState().set({ selectedWs: null, draftRepo: null, addonPage: null, prsPage: false, automationsPage: false, continuePage: false, usagePage: true, panesShown: false })
}

export function openAutomationsPage() {
  useStore.getState().set({ selectedWs: null, draftRepo: null, addonPage: null, prsPage: false, automationsPage: true, continuePage: false, usagePage: false, panesShown: false })
}

let inboxLoad: Promise<void> | null = null

const INBOX_CACHE_KEY = 'choo.prInbox'

/** The PR list from the last successful load, so the page has something to show at once and when GitHub is down. */
function readInboxCache(): PrInbox | null {
  try {
    const raw = localStorage.getItem(INBOX_CACHE_KEY)
    return raw ? (JSON.parse(raw) as PrInbox) : null
  } catch {
    return null
  }
}

function writeInboxCache(inbox: PrInbox) {
  try {
    localStorage.setItem(INBOX_CACHE_KEY, JSON.stringify(inbox))
  } catch {
    // Storage full or unavailable: the list just loads from GitHub next time.
  }
}

/** A fresh PRs list, from a load here or a background check in the main process. */
export function applyPrInbox(inbox: PrInbox) {
  writeInboxCache(inbox)
  useStore.getState().set({ prInbox: inbox, prInboxError: null })
}

/** Clears the "changed for you" mark on a PR and looks at GitHub again if it's been a while. */
export function reviewingPr(pr: InboxPr) {
  if (pr.update?.fresh) void window.api.reviewsSeen([`${pr.repo}#${pr.number}`]).catch(() => {})
  void window.api.reviewsCheckSoon().catch(() => {})
}

/** Reloads the PRs list. Calls made while a load is running share it. */
export function refreshPrInbox(): Promise<void> {
  inboxLoad ??= (async () => {
    useStore.getState().set({ prInboxLoading: true })
    try {
      applyPrInbox(await window.api.prInbox())
    } catch (e) {
      useStore.getState().set({ prInboxError: e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e) })
    } finally {
      useStore.getState().set({ prInboxLoading: false })
      inboxLoad = null
    }
  })()
  return inboxLoad
}

/**
 * Opens a workspace checked out on a PR's branch, on the Review tab. Reuses one that's already open,
 * and clones the repo first when it isn't a project yet. With a project, the workspace opens in it; without
 * one, a new workspace opens in the repo's default project from the PRs page, if it has one.
 */
export async function openPrWorkspace(pr: InboxPr, groupId?: string) {
  const st = useStore.getState()
  reviewingPr(pr)
  const project: string | undefined = groupId ?? (st.settings.experimentalProjects ? defaultProjectFor(pr.repo, st.settings.prsDefaultProject, st.groups.map((g) => g.id)) : undefined)
  if (pr.workspaceId && st.workspaces.some((w) => w.id === pr.workspaceId && !w.archived)) {
    if (groupId) {
      await window.api.setWorkspaceProject(pr.workspaceId, groupId)
      await refreshState()
    }
    st.set({ rightOpen: true, rightTab: 'review' })
    st.selectWorkspace(pr.workspaceId)
    return
  }
  let repoId = pr.repoId
  if (!repoId || !st.repos.some((r) => r.id === repoId)) repoId = (await window.api.cloneRepo(pr.repo)).id
  const { workspace, chat } = await window.api.createWorkspace(repoId, { kind: 'pr', number: pr.number }, [], { reuse: true })
  // In a project, the review reads the project's memory (docs/prd/review-memory.md).
  // The repo's default never moves a reused workspace that's already in a project; picking one does.
  const into = groupId ?? (workspace.orchestratorId ? undefined : project)
  if (into) await window.api.setWorkspaceProject(workspace.id, into)
  await refreshState()
  const now = useStore.getState()
  now.setActiveChat(workspace.id, chat.id)
  now.set({ rightOpen: true, rightTab: 'review' })
  now.selectWorkspace(workspace.id)
  void refreshStats(workspace.id)
  void refreshPrInbox()
}

/**
 * Adds a PR to a project, or to one of its threads, without leaving the screen you're on: reuses the
 * workspace already on it (moving it here) or clones and opens one. Returns the workspace id.
 */
export async function addPrToProject(pr: InboxPr, groupId: string, threadId?: string): Promise<string> {
  const st = useStore.getState()
  let wsId = pr.workspaceId && st.workspaces.some((w) => w.id === pr.workspaceId && !w.archived) ? pr.workspaceId : undefined
  if (!wsId) {
    let repoId = pr.repoId
    if (!repoId || !st.repos.some((r) => r.id === repoId)) repoId = (await window.api.cloneRepo(pr.repo)).id
    wsId = (await window.api.createWorkspace(repoId, { kind: 'pr', number: pr.number }, [], { reuse: true })).workspace.id
  }
  await window.api.setWorkspaceProject(wsId, groupId, threadId ?? null)
  await refreshState()
  void refreshPrInbox()
  return wsId
}

/** Moves a workspace to a project thread, to a project with no thread (`threadId` null), or out of projects (`groupId` null). */
export async function moveWorkspace(wsId: string, groupId: string | null, threadId: string | null = null) {
  await window.api.setWorkspaceProject(wsId, groupId, groupId ? threadId : undefined)
  await refreshState()
}

export async function refreshAddons(fresh = false) {
  try {
    useStore.getState().set({ addons: await window.api.addonsList(fresh) })
    useStore.getState().set({ addonPins: await window.api.addonPins() })
  } catch {
    /* Claude Code isn't available; Settings > Add-ons shows why */
  }
}

/**
 * The add-ons a project pins that still need the person: not on, and not a recommendation they
 * turned down. Pins are checked now and then; the add-on list is live, so its state wins.
 */
export function pinsToSetUp(pin: PinStatus | undefined, addons: AddonInfo[], dismissed: string[] = []): PinnedAddon[] {
  return (pin?.addons ?? [])
    .map((a) => ({ ...a, state: addons.find((x) => x.id.toLowerCase() === a.id.toLowerCase())?.state ?? a.state }))
    .filter((a) => a.state !== 'on' && (a.required || !dismissed.includes(a.id)))
}

export interface DraftContext {
  images: string[]
  files: string[]
  folders: string[]
  /** Workspace ids whose worktrees the agent can see. */
  links: string[]
}

export async function createWorkspace(repoId: string, opts: { source?: WorkspaceSource; text: string; model: ModelId; effort: Effort; extra?: DraftContext }) {
  const st = useStore.getState()
  const linked = (opts.extra?.links ?? []).map((id) => st.workspaces.find((w) => w.id === id)).filter((w): w is Workspace => !!w)
  const files = opts.extra?.files ?? []
  const folders = [...(opts.extra?.folders ?? []), ...linked.map((w) => w.path), ...files.map((f) => f.slice(0, f.lastIndexOf('/')))]
  const { workspace, chat, context } = await window.api.createWorkspace(repoId, opts.source, folders)
  await window.api.updateChat(chat.id, { model: opts.model, effort: opts.effort })
  await refreshState()
  useStore.getState().setActiveChat(workspace.id, chat.id)
  useStore.getState().selectWorkspace(workspace.id)
  const notes: string[] = []
  if (linked.length)
    notes.push(
      'Linked workspaces (other worktrees you can read and edit):\n' +
        linked.map((w) => `- ${w.title} (${st.repos.find((r) => r.id === w.repoId)?.name ?? 'repo'}, branch ${w.branch}): ${w.path}`).join('\n')
    )
  if (files.length) notes.push('Attached files:\n' + files.map((f) => `- ${f}`).join('\n'))
  if (opts.extra?.folders.length) notes.push('Extra folders you can use:\n' + opts.extra.folders.map((f) => `- ${f}`).join('\n'))
  const images = opts.extra?.images ?? []
  const prompt = [context, ...notes, opts.text.trim() || (images.length ? 'See the attached image.' : '')].filter(Boolean).join('\n\n')
  if (prompt) await window.api.sendMessage(chat.id, prompt, images)
}

/** Opens the repo's orchestrator, which starts and directs workspaces for you. */
export async function openOrchestrator(repoId: string) {
  try {
    const { workspace, chat } = await window.api.openOrchestrator(repoId)
    await refreshState()
    useStore.getState().setActiveChat(workspace.id, chat.id)
    useStore.getState().selectWorkspace(workspace.id)
  } catch (e) {
    reportError(e)
  }
}

/** Opens a project group's orchestrator, which directs workspaces across all of its repos. */
/** Opens a project's orchestrator workspace on one chat: `chatId` (a thread), or the orchestrator chat. */
export async function openGroupOrchestrator(groupId: string, chatId?: string) {
  try {
    const { workspace, chat } = await window.api.openGroupOrchestrator(groupId)
    await refreshState()
    useStore.getState().setActiveChat(workspace.id, chatId ?? chat.id)
    useStore.getState().selectWorkspace(workspace.id)
  } catch (e) {
    reportError(e)
  }
}

/** Resolve a project thread (it leaves the sidebar and Threads panel, kept and findable) or reopen it. */
export async function resolveThread(chatId: string, resolved: boolean) {
  try {
    useStore.getState().upsertChat(await window.api.resolveThread(chatId, resolved))
  } catch (e) {
    reportError(e)
  }
}

/** Give a project thread the name the person typed. */
export async function renameThread(chatId: string, title: string) {
  const t = title.replace(/\s+/g, ' ').trim()
  const chat = useStore.getState().chats.find((c) => c.id === chatId)
  if (!t || !chat || t === chat.title) return
  useStore.getState().upsertChat({ ...chat, title: t })
  try {
    useStore.getState().upsertChat(await window.api.updateChat(chatId, { title: t }))
  } catch (e) {
    reportError(e)
  }
}

/** Ask Haiku for a fresh name for a project thread, from what its conversation is about now. */
export async function regenerateThreadName(chatId: string) {
  const mark = (on: boolean) => {
    const { [chatId]: _, ...rest } = useStore.getState().namingChats
    useStore.getState().set({ namingChats: on ? { ...rest, [chatId]: true } : rest })
  }
  mark(true)
  try {
    const title = await window.api.regenerateChatName(chatId)
    const chat = useStore.getState().chats.find((c) => c.id === chatId)
    if (chat) useStore.getState().upsertChat({ ...chat, title })
  } catch (e) {
    reportError(e)
  } finally {
    mark(false)
  }
}

/** Hide or show a sidebar row (an Orchestrator or add-on row). Keys come from shared/sidebarHidden.ts. */
export function setSidebarRowHidden(keys: string | string[], hidden: boolean) {
  saveSidebarList('sidebarHidden', keys, hidden)
}

/** Order the work under project threads (the sort arrow on a thread row). Saved, so it sticks across restarts. */
export function setProjectWorkSort(sort: NonNullable<Settings['projectWorkSort']>) {
  useStore.getState().set({ settings: { ...useStore.getState().settings, projectWorkSort: sort } })
  void window.api
    .saveSettings({ projectWorkSort: sort })
    .then((settings) => useStore.getState().set({ settings }))
    .catch(reportError)
}

/** Save a dragged sidebar or right panel width (shared/panelWidths.ts clamps it when drawn). */
export function savePanelWidth(field: 'sidebarWidth' | 'rightWidth' | 'threadsWidth', width: number | undefined) {
  useStore.getState().set({ settings: { ...useStore.getState().settings, [field]: width } })
  void window.api
    .saveSettings({ [field]: width })
    .then((settings) => useStore.getState().set({ settings }))
    .catch(reportError)
}

/** Expand the right panel over the chat area, or put it back. Expanding opens it if it was hidden. */
export function toggleRightExpanded(on = !useStore.getState().rightExpanded) {
  if (!on) return useStore.getState().set({ rightExpanded: false })
  setRightOpen(true)
  useStore.getState().set({ rightExpanded: true })
}

/** The workspace the right panel is beside. */
function rightPanelWs(st: St = useStore.getState()): Workspace | undefined {
  return st.workspaces.find((w) => w.id === st.rightWs && !w.archived)
}

/**
 * Whether the right panel beside `ws` is shown. An orchestrator's Analytics panel and a
 * workspace's Details panel each keep their own open state, so closing one doesn't hide the other.
 */
export function isRightOpen(st: St, ws: Workspace | null | undefined = rightPanelWs(st)): boolean {
  return ws?.orchestrator ? st.analyticsOpen : st.rightOpen
}

/** Shows or hides the right panel beside `ws` (by default the one on screen). Hiding it also puts an expanded panel back. */
export function setRightOpen(open: boolean, ws: Workspace | null | undefined = rightPanelWs()) {
  const patch: Partial<UI> = ws?.orchestrator ? { analyticsOpen: open } : { rightOpen: open }
  if (!open) patch.rightExpanded = false
  useStore.getState().set(patch)
  if (!ws?.orchestrator) return
  try {
    localStorage.setItem('analytics-panel', open ? 'open' : 'closed')
  } catch {
    /* storage unavailable */
  }
}

/** Collapse a project in the sidebar so only its row shows, or expand it again. */
export function setRepoCollapsed(repoId: string, collapsed: boolean) {
  saveSidebarList('sidebarCollapsed', repoId, collapsed)
}

/** Fold repos on the PRs page so only their header shows, or unfold them. Saved in settings, so it survives restarts. */
export function setPrReposCollapsed(repos: string | string[], collapsed: boolean) {
  saveSidebarList('prsCollapsed', repos, collapsed)
}

function saveSidebarList(field: 'sidebarHidden' | 'sidebarCollapsed' | 'prsCollapsed', keys: string | string[], on: boolean) {
  const cur = useStore.getState().settings[field] ?? []
  const next = [keys].flat().reduce((list, key) => toggleHidden(list, key, on), cur)
  if (next === cur) return
  useStore.getState().set({ settings: { ...useStore.getState().settings, [field]: next } })
  void window.api
    .saveSettings({ [field]: next })
    .then((settings) => useStore.getState().set({ settings }))
    .catch(reportError)
}

export function editGroup(groupId: string | null) {
  useStore.getState().set({ modal: 'group', editGroup: groupId })
}

export async function addRepository() {
  try {
    const repo = await window.api.pickAndAddRepo()
    if (repo) await refreshState()
  } catch (e) {
    reportError(e)
  }
}

export async function newChatTab(wsId: string) {
  const chat = await window.api.createChat(wsId)
  useStore.getState().upsertChat(chat)
  useStore.getState().setActiveChat(wsId, chat.id)
}

export async function closeChatTab(chatId: string) {
  const s = useStore.getState()
  const chat = s.chats.find((c) => c.id === chatId)
  if (!chat) return
  const siblings = s.chats.filter((c) => c.workspaceId === chat.workspaceId)
  if (siblings.length <= 1) return // keep at least one tab
  await window.api.closeChat(chatId)
  s.removeChat(chatId)
  const next = siblings.find((c) => c.id !== chatId)
  if (next && s.activeChat[chat.workspaceId] === chatId) s.setActiveChat(chat.workspaceId, next.id)
}

export function nextUnread(): { wsId: string; chatId: string } | null {
  const s = useStore.getState()
  const cur = s.selectedWs ? s.activeChat[s.selectedWs] : null
  const live = new Set(s.workspaces.filter((w) => !w.archived).map((w) => w.id))
  const c = s.chats.find((c) => c.unread && c.id !== cur && live.has(c.workspaceId))
  return c ? { wsId: c.workspaceId, chatId: c.id } : null
}

export function goToNextUnread() {
  const n = nextUnread()
  if (!n) return
  const s = useStore.getState()
  s.setActiveChat(n.wsId, n.chatId)
  s.selectWorkspace(n.wsId)
}

/** A comment on a range of lines in the diff, queued in the composer until sent. */
export interface CodeComment {
  id: string
  file: string
  /** Line numbers in the new file, or in the old file for removed lines. */
  start: number
  end: number
  side: 'new' | 'old'
  /** The commented lines, as shown in the diff. */
  code: string
  text: string
  /** agent: sent with the next chat message. github: a draft in the person's review, posted on submit. Missing means agent. */
  dest?: CommentDest
  /** Copied from a reviewer-agent finding. */
  fromFinding?: boolean
  /** Drafted by an AI review: the review chat it came from, which kind of review, and the finding's severity. */
  reviewChat?: string
  reviewSource?: 'code' | 'security'
  severity?: ReviewFinding['severity']
  /** The person changed the AI's text, so a new review run keeps it instead of replacing it. */
  edited?: boolean
  /** What the AI first wrote, so submitting can tell what the person changed (review lessons). */
  aiText?: string
  /** The AI's one-line gist of the comment, shown in the Review tab's list. Never posted; cleared when the text is edited. */
  tldr?: string
  /** Talking an AI draft over with the review chat that wrote it: the turns so far. */
  discussion?: DiscussionTurn[]
  /** The discussion turn waiting for the review chat's answer. */
  discussing?: string
  /** The worktree's commit the line numbers belong to; moved along when new commits come in. */
  commit?: string
  /** New commits changed the commented lines: shown for the person to check before it's posted. */
  stale?: boolean
}

export const destOf = (c: CodeComment): CommentDest => c.dest ?? 'agent'

/** An AI-drafted review comment the person deleted, kept until the review is submitted to learn from. */
export interface DroppedDraft {
  file: string
  start: number
  end: number
  text: string
}

function loadDropped(): Record<string, DroppedDraft[]> {
  try {
    return JSON.parse(localStorage.getItem('droppedDrafts') ?? '{}') as Record<string, DroppedDraft[]>
  } catch {
    return {}
  }
}

/** The person's deleted AI drafts in a workspace's review, cleared on submit or discard. */
export function setDroppedDrafts(wsId: string, fn: (list: DroppedDraft[]) => DroppedDraft[]) {
  const st = useStore.getState()
  const all = { ...st.droppedDrafts, [wsId]: fn(st.droppedDrafts[wsId] ?? []).slice(-50) }
  if (!all[wsId].length) delete all[wsId]
  st.set({ droppedDrafts: all })
  try {
    localStorage.setItem('droppedDrafts', JSON.stringify(all))
  } catch {
    /* storage unavailable */
  }
}

/** Deletes a draft comment. An AI draft in the GitHub review is remembered, so submitting can learn from it. */
export function removeCodeComment(wsId: string, id: string) {
  const c = (useStore.getState().codeComments[wsId] ?? []).find((x) => x.id === id)
  clearDraftEdit(wsId, id)
  setCodeComments(wsId, (list) => list.filter((x) => x.id !== id))
  if (c?.aiText && destOf(c) === 'github') setDroppedDrafts(wsId, (list) => [...list, { file: c.file, start: c.start, end: c.end, text: c.aiText! }])
}

/** Opens a draft comment where it sits in the diff and makes it the one being gone through. */
export function goToDraft(wsId: string, c: CodeComment) {
  const s = useStore.getState()
  s.set({ currentDraft: { ...s.currentDraft, [wsId]: c.id }, draftNav: s.draftNav + 1 })
  openDoc(wsId, { kind: 'diff', path: c.file, ...(c.end > 0 && c.side === 'new' ? { line: c.end } : {}) })
}

/** Saves an edit to a draft's text. A changed AI draft is marked edited and loses its tl;dr, which no longer fits. */
export function editCodeComment(wsId: string, id: string, text: string) {
  clearDraftEdit(wsId, id)
  setCodeComments(wsId, (list) => list.map((x) => (x.id !== id || x.text === text ? x : { ...x, text, tldr: undefined, ...(x.reviewChat ? { edited: true } : {}) })))
}

/** Records an in-progress edit to a draft comment so navigating, switching files or submitting never drops it or posts the old version. */
export function setDraftEdit(wsId: string, id: string, text: string) {
  const st = useStore.getState()
  const saved = (st.codeComments[wsId] ?? []).find((x) => x.id === id)
  const wsEdits = { ...(st.draftEdits[wsId] ?? {}) }
  if (saved && saved.text === text) delete wsEdits[id]
  else wsEdits[id] = text
  const all = { ...st.draftEdits }
  if (Object.keys(wsEdits).length) all[wsId] = wsEdits
  else delete all[wsId]
  st.set({ draftEdits: all })
}

/** Clears an in-progress edit for one draft (or every draft in the workspace when `id` is omitted). */
export function clearDraftEdit(wsId: string, id?: string) {
  const st = useStore.getState()
  const wsEdits = st.draftEdits[wsId]
  if (!wsEdits) return
  if (id === undefined) {
    const all = { ...st.draftEdits }
    delete all[wsId]
    st.set({ draftEdits: all })
    return
  }
  if (!(id in wsEdits)) return
  const next = { ...wsEdits }
  delete next[id]
  const all = { ...st.draftEdits }
  if (Object.keys(next).length) all[wsId] = next
  else delete all[wsId]
  st.set({ draftEdits: all })
}

/** Commits one draft's in-progress edit into `codeComments`. Returns false only when the edit is blank. */
export function commitDraftEdit(wsId: string, id: string): boolean {
  const st = useStore.getState()
  const edits = st.draftEdits[wsId]
  if (!edits || !(id in edits)) return true
  const text = edits[id]
  if (!text.trim()) return false
  editCodeComment(wsId, id, text)
  return true
}

/**
 * Commits all valid in-progress edits for a workspace (optionally restricted to `ids`). Blank edits
 * stay open and are returned in `invalid` so submit can stop rather than post an old version.
 */
export function commitAllDraftEdits(wsId: string, ids?: string[]): { committed: string[]; invalid: string[] } {
  const edits = useStore.getState().draftEdits[wsId]
  if (!edits) return { committed: [], invalid: [] }
  const filter = ids ? new Set(ids) : null
  const committed: string[] = []
  const invalid: string[] = []
  for (const [id, text] of Object.entries(edits)) {
    if (filter && !filter.has(id)) continue
    if (!text.trim()) {
      invalid.push(id)
      continue
    }
    editCodeComment(wsId, id, text)
    committed.push(id)
  }
  return { committed, invalid }
}

/** Your GitHub review's drafts in reading order (file, then line), as the Review tab numbers them and Next goes through them. */
export function reviewOrder(list: CodeComment[]): CodeComment[] {
  return list.filter((c) => destOf(c) === 'github').sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.start - b.start || a.end - b.end))
}

/** Comments per file, for counts in the Changes list: the workspace's drafts plus the PR's open line threads. */
export function commentCounts(drafts: Pick<CodeComment, 'file'>[], threads: Pick<PrComment, 'kind' | 'path'>[] = []): Map<string, number> {
  const m = new Map<string, number>()
  const add = (f: string) => m.set(f, (m.get(f) ?? 0) + 1)
  for (const c of drafts) add(c.file)
  for (const t of threads) if (t.kind === 'inline' && t.path) add(t.path)
  return m
}

/** The first sentence of a comment, for a draft without a tl;dr. Suggested changes are left out. */
export function gist(c: Pick<CodeComment, 'text' | 'tldr'>): string {
  if (c.tldr) return c.tldr
  const msg = splitSuggestion(c.text).message.trim().replace(/\s+/g, ' ')
  const m = msg.match(/^.+?[.!?](?=\s|$)/)
  return m ? m[0] : msg
}


/** Drafts survive a restart: a half-written review is too much to lose. */
function loadSinceReviewOn(): Record<string, boolean | undefined> {
  try {
    return JSON.parse(localStorage.getItem('sinceReviewOn') ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}

function loadCodeComments(): Record<string, CodeComment[]> {
  try {
    return JSON.parse(localStorage.getItem('codeComments') ?? '{}') as Record<string, CodeComment[]>
  } catch {
    return {}
  }
}

function loadDraftedReviews(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem('draftedReviews') ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

function loadPrQueue(): Record<string, PrComment[]> {
  try {
    return JSON.parse(localStorage.getItem('prQueue') ?? '{}') as Record<string, PrComment[]>
  } catch {
    return {}
  }
}

/** The PR comments waiting in a workspace's composer as chips. */
export function setPrQueue(wsId: string, fn: (list: PrComment[]) => PrComment[]) {
  const st = useStore.getState()
  const all = { ...st.prQueue, [wsId]: fn(st.prQueue[wsId] ?? []) }
  if (!all[wsId].length) delete all[wsId]
  st.set({ prQueue: all })
  try {
    localStorage.setItem('prQueue', JSON.stringify(all))
  } catch {
    /* storage unavailable */
  }
}

/** Adds PR comments to the composer of the workspace's chat, once each, and switches to that chat. */
export function queuePrComments(wsId: string, chatId: string | undefined, items: PrComment[]) {
  if (chatId) useStore.getState().setActiveChat(wsId, chatId)
  setPrQueue(wsId, (list) => [...list, ...items.filter((c) => !list.some((x) => x.id === c.id))])
}

export function setCodeComments(wsId: string, fn: (list: CodeComment[]) => CodeComment[]) {
  const st = useStore.getState()
  const all = { ...st.codeComments, [wsId]: fn(st.codeComments[wsId] ?? []) }
  if (!all[wsId].length) delete all[wsId]
  st.set({ codeComments: all })
  try {
    localStorage.setItem('codeComments', JSON.stringify(all))
  } catch {
    /* storage unavailable */
  }
}

/**
 * Set while reviewing an open PR: agent comments then ask for advice, not commits. Follows the workspace's
 * Build/Review mode when given, else PR ownership.
 */
export function reviewTarget(r: { pr: PrInfo; info: PrReviewInfo } | null | undefined, mode?: 'build' | 'review'): { number: number; author: string } | undefined {
  const reviewing = mode ? mode === 'review' : isTheirs(r?.info)
  return r && r.pr.state === 'OPEN' && reviewing ? { number: r.pr.number, author: r.info.author } : undefined
}

/**
 * The message that sends queued code comments, followed by anything typed in the composer. On someone
 * else's PR the agent is told to advise only, since the branch isn't the person's to push to.
 */
export function codeCommentsMessage(list: CodeComment[], text: string, review?: { number: number; author: string }): string {
  const parts = list.map((c) => {
    const where = `${c.file}:${c.start === c.end ? c.start : `${c.start}-${c.end}`}${c.side === 'old' ? ' (removed lines)' : ''}`
    const code = c.code.split('\n').map((l) => `    ${l}`).join('\n')
    return `${where}\n${code}\n${c.text}`
  })
  const head = review
    ? `I'm reviewing @${review.author}'s PR #${review.number}, so don't commit or push. Answer each comment on the code (${list.length}); where a change is warranted, write it as a GitHub \`\`\`suggestion block I can post in my review.`
    : `Comments on the code (${list.length}):`
  return [head, ...parts, ...(text ? [text] : [])].join('\n\n')
}

/** Opens the workspace's Reflect tab, which runs the reflect agent with this feedback. */
export function startReflect(wsId: string, feedback: string, archiveAfter: boolean) {
  const s = useStore.getState()
  s.set({ reflects: { ...s.reflects, [wsId]: { feedback, archiveAfter } } })
  openDoc(wsId, { kind: 'reflect', path: 'Reflect' })
}

/** Closes the Reflect tab, stopping the agent if it's still reading. */
export function closeReflect(wsId: string) {
  const s = useStore.getState()
  void window.api.cancelReflect(wsId)
  s.set({ reflects: { ...s.reflects, [wsId]: undefined } })
  const leaf = s.layout && L.leafOfWorkspace(s.layout, wsId)
  if (leaf?.view.kind === 'workspace') {
    for (const g of L.leavesOf(leaf.view.inner)) if (g.doc?.kind === 'reflect') setGroupDoc(leaf.id, g.id, null)
    return
  }
  const open = s.openDoc[wsId]
  s.set({ openDoc: { ...s.openDoc, [wsId]: open?.kind === 'reflect' ? null : (open ?? null) } })
}

/**
 * Shows a diff or file in the workspace's file group: the one a file was last looked at in, so
 * files keep opening beside the chat rather than over it. Reflect, or null to go back to the chat,
 * applies to the focused group.
 */
export const editKey = (wsId: string, path: string) => `${wsId}\u0000${path}`

/** Switches a file tab between reading and editing. */
export function setEditing(wsId: string, path: string, on: boolean) {
  const cur = useStore.getState().editingFiles
  const key = editKey(wsId, path)
  if (!!cur[key] === on) return
  const next = { ...cur }
  if (on) next[key] = true
  else delete next[key]
  useStore.getState().set({ editingFiles: next })
}

/** Opens a workspace file in a tab, ready to edit (from a diff, the Changes list or All files). */
export function editFile(wsId: string, path: string, line?: number) {
  setEditing(wsId, path, true)
  openDoc(wsId, { kind: 'file', path, ...(line ? { line } : {}) })
}

export function openDoc(wsId: string, doc: Doc | null) {
  const s = useStore.getState()
  const leaf = s.layout && L.leafOfWorkspace(s.layout, wsId)
  if (leaf?.view.kind === 'workspace') return updateWorkspaceView(leaf.id, (v) => L.openDoc(v, doc))
  s.set({ openDoc: { ...s.openDoc, [wsId]: doc } })
}

export async function restoreWorkspace(wsId: string) {
  try {
    await window.api.restoreWorkspace(wsId)
    await refreshState()
    useStore.getState().selectWorkspace(wsId)
    void refreshStats(wsId)
  } catch (e) {
    reportError(e)
  }
}

export function addPermission(req: PermissionRequest) {
  const s = useStore.getState()
  const list = (s.permissions[req.chatId] ?? []).filter((r) => r.id !== req.id)
  s.set({ permissions: { ...s.permissions, [req.chatId]: [...list, req] } })
}

export function removePermission(id: string) {
  const s = useStore.getState()
  const next: Record<string, PermissionRequest[]> = {}
  for (const [k, v] of Object.entries(s.permissions)) next[k] = v.filter((r) => r.id !== id)
  s.set({ permissions: next })
}

export function openPalette(mode: PaletteMode = 'all') {
  const s = useStore.getState()
  if (s.modal === 'palette' && s.paletteMode === mode) return s.set({ modal: null })
  s.set({ modal: 'palette', paletteMode: mode })
}

export async function archiveWorkspace(wsId: string) {
  try {
    await window.api.archiveWorkspace(wsId)
    await refreshState()
    if (useStore.getState().selectedWs === wsId) useStore.getState().selectWorkspace(null)
  } catch (e) {
    reportError(e)
  }
}

/** "3mo", "7d", "5h", "2m", "now". */
export function ago(ts: number, now = Date.now()): string {
  const s = Math.max(0, (now - ts) / 1000)
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`
  if (s < 86400 * 365) return `${Math.floor(s / (86400 * 30))}mo`
  return `${Math.floor(s / (86400 * 365))}y`
}

/** Model name with its current version when known, e.g. "Opus 5.5". */
export function modelLabel(id: ModelId, details = useStore.getState().modelDetails): string {
  return details[id]?.displayName ?? modelName(id)
}

export async function loadModelDetails() {
  try {
    useStore.getState().set({ modelDetails: await window.api.modelDetails() })
  } catch {
    /* labels fall back to plain names */
  }
}

/** Reloads a stacked workspace's status (git, PRs, comments, checks) into the store. */
export async function loadStack(wsId: string): Promise<void> {
  try {
    const st = await window.api.stackStatus(wsId)
    useStore.getState().set({ stacks: { ...useStore.getState().stacks, [wsId]: st } })
  } catch {
    // Keep the last status; the next change or poll tries again.
  }
}
