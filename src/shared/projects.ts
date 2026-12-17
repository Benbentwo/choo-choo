import type { Chat, ChatItem, Repo, RepoGroup, Workspace } from './types'

/**
 * Projects: a project group seen as one big piece of work. The person mostly talks to the
 * project's orchestrator chat, which forwards each message to the thread it belongs to.
 * Threads are more chats on the same orchestrator workspace. Each thread owns the workspaces it
 * starts, and the sidebar lists them by thread, then repo. See docs/prd/projects.md.
 */

/** First line of a message the orchestrator chat forwarded into a thread. */
export const ROUTED_PREFIX = '[Sent here from the orchestrator chat]'

/** Whether a message was forwarded from the orchestrator chat, and its text without the marker. */
export function stripRouted(text: string): { routed: boolean; text: string } {
  if (!text.startsWith(ROUTED_PREFIX)) return { routed: false, text }
  return { routed: true, text: text.slice(ROUTED_PREFIX.length).replace(/^\s*\n/, '') }
}

/**
 * The first message of a thread an add-on started, under a line saying so. The line is part of the
 * message, so the orchestrator reads it as well as the person, and it survives a wait in Up next.
 */
export function addonMessage(addonName: string, text: string): string {
  return `[Sent by the add-on "${addonName.replace(/["\[\]]/g, '').replace(/\s+/g, ' ').trim()}" on the person's behalf]\n${text}`
}

/** The add-on that sent a message, when one did, and the text without the marker line. */
export function stripAddon(text: string): { addon?: string; text: string } {
  const m = /^\[Sent by the add-on "([^"\n]*)" on the person's behalf\]\n/.exec(text)
  return m ? { addon: m[1], text: text.slice(m[0].length) } : { text }
}

/**
 * What the person wrote in the orchestrator chat's current turn (everything after the last finished
 * turn), word for word, with any images. Automatic updates and messages the app sent are left out.
 */
export function personTurn(items: ChatItem[]): { text: string; images: string[] } {
  const texts: string[] = []
  const images: string[] = []
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind === 'result') break
    if (it.kind !== 'user' || it.fromAdvisor || it.afterRestart || it.unsent || it.text.startsWith(AUTO_UPDATE_PREFIX) || stripAddon(it.text).addon !== undefined) continue
    texts.unshift(it.text)
    images.unshift(...(it.images ?? []))
  }
  return { text: texts.join('\n\n').trim(), images }
}

/** Starts the orchestrator chat's own words in a forwarded message, after the person's. */
export const ROUTED_NOTE = 'Note from the orchestrator chat:'

/**
 * A message forwarded into a thread: the person's words exactly as they wrote them, then the
 * orchestrator chat's note, so the thread can tell the two apart. Like a claude.ai project, the app
 * copies the person's message instead of letting Claude retype it.
 */
export function routedMessage(person: string, note?: string): string {
  const n = note?.trim()
  if (!person.trim()) return `${ROUTED_PREFIX}\n${ROUTED_NOTE} (no new message from the person)\n${n ?? ''}`.trimEnd()
  return [ROUTED_PREFIX, person.trim(), ...(n ? ['', ROUTED_NOTE, n] : [])].join('\n')
}

/** First line of the message that wakes an orchestrator when workspaces it started finish. */
export const AUTO_UPDATE_PREFIX = '[Automatic update from Choo Choo, not from the person]'

export type AutoUpdateState = 'finished' | 'error' | 'needs-approval'
export type AutoUpdateEntry = { title: string; id: string; state: AutoUpdateState }

const AUTO_UPDATE_WORDS: Record<AutoUpdateState, string> = {
  finished: 'finished',
  error: 'hit an error',
  'needs-approval': 'is waiting for the person to approve a tool call'
}

/** One workspace's line in an automatic update, as the orchestrator reads it. */
export function autoUpdateLine(d: AutoUpdateEntry): string {
  return `- ${d.title} (${d.id}) ${AUTO_UPDATE_WORDS[d.state]}.`
}

/** The workspaces an automatic update reported, or null when the message isn't one. */
export function parseAutoUpdate(text: string): AutoUpdateEntry[] | null {
  if (!text.startsWith(AUTO_UPDATE_PREFIX)) return null
  const out: AutoUpdateEntry[] = []
  for (const line of text.split('\n')) {
    const m = /^- (.*) \(([^()\s]+)\) (.+)\.$/.exec(line)
    const state = m && (Object.keys(AUTO_UPDATE_WORDS) as AutoUpdateState[]).find((s) => AUTO_UPDATE_WORDS[s] === m[3])
    if (m && state) out.push({ title: m[1], id: m[2], state })
  }
  return out
}

/** The orchestrator chat: the first chat on the orchestrator workspace that isn't a thread. */
export function routerChat(chats: Chat[], orchWsId: string): Chat | undefined {
  return chats.find((c) => c.workspaceId === orchWsId && !c.thread)
}

/** A project's threads, newest first. Resolved ones too unless `open` is set. */
export function projectThreads(chats: Chat[], orchWsId: string, opts: { open?: boolean } = {}): Chat[] {
  return chats.filter((c) => c.workspaceId === orchWsId && c.thread && !(opts.open && c.resolved)).sort((a, b) => b.createdAt - a.createdAt)
}

/** A project's resolved threads, most recently resolved first, for its Resolved list. */
export function resolvedThreads(chats: Chat[], orchWsId: string): Chat[] {
  return chats.filter((c) => c.workspaceId === orchWsId && c.thread && c.resolved).sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0))
}

export type PrState = 'OPEN' | 'MERGED' | 'CLOSED'

/** The workspaces a thread owns (open or archived), never the orchestrator itself. */
export function threadWorkspaces(threadId: string, workspaces: Workspace[]): Workspace[] {
  return workspaces.filter((w) => w.threadId === threadId && !w.orchestrator)
}

/** Whether a workspace's work is over: archived, or its PR merged or closed. No PR yet means still open. */
export function workDone(ws: Workspace, pr: PrState | null | undefined): boolean {
  return !!ws.archived || pr === 'MERGED' || pr === 'CLOSED'
}

/**
 * Whether the app should resolve a thread on its own: it owns at least one workspace, every one is
 * archived or has a merged or closed PR, it isn't running, and the person has read its last reply.
 * After the person reopens a thread, it resolves again only once work started since then is done.
 * A thread that never started work (just a conversation) is left for the person to resolve.
 */
export function shouldAutoResolve(thread: Chat, owned: Workspace[], prState: (wsId: string) => PrState | null | undefined): boolean {
  if (!thread.thread || thread.resolved || thread.status === 'running' || thread.unread) return false
  if (!owned.length) return false
  if (thread.reopenedAt && !owned.some((w) => w.createdAt > thread.reopenedAt!)) return false
  return owned.every((w) => workDone(w, prState(w.id)))
}

/** The note a thread's transcript gets when it is resolved or reopened. */
export function resolveNote(resolved: boolean, by: Chat['resolvedBy'] | 'message'): string {
  if (!resolved) return by === 'message' ? 'Reopened: a new message came in.' : 'Reopened.'
  if (by === 'auto') return 'Resolved: all of its work is merged, closed or archived. It is hidden from the sidebar; find it under Resolved or with ⌘K.'
  if (by === 'agent') return 'Resolved by Claude. It is hidden from the sidebar; find it under Resolved or with ⌘K.'
  return 'Resolved. It is hidden from the sidebar; find it under Resolved or with ⌘K.'
}

/** Where a finished workspace's update goes: the thread that started it, or the orchestrator chat. */
export function updateTarget(ws: Workspace, chats: Chat[], orchWsId: string): Chat | undefined {
  const thread = ws.threadId ? chats.find((c) => c.id === ws.threadId && c.workspaceId === orchWsId) : undefined
  return thread ?? routerChat(chats, orchWsId) ?? chats.find((c) => c.workspaceId === orchWsId)
}

/** A short thread title from the first message: its first line, cut at a word. */
export function threadTitle(text: string): string {
  const line = stripAddon(stripRouted(text).text).text.trim().split('\n')[0].replace(/\s+/g, ' ')
  if (line.length <= 40) return line || 'New thread'
  const cut = line.slice(0, 40)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : 40)}…`
}

/** Workspaces that belong to a project: started by its orchestrator and still open. */
export function projectWorkspaces(group: RepoGroup, workspaces: Workspace[]): Workspace[] {
  return workspaces.filter((w) => !w.archived && !w.orchestrator && w.orchestratorId === group.id)
}

/** A project's archived workspaces, most recently archived first, for its Archived list. */
export function projectArchived(group: RepoGroup, workspaces: Workspace[]): Workspace[] {
  return workspaces.filter((w) => w.archived && !w.orchestrator && w.orchestratorId === group.id).sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0))
}

/** Whether a workspace belongs to some project, so the plain repo list leaves it out. */
export function inProject(ws: Workspace, groups: RepoGroup[]): boolean {
  return !!ws.orchestratorId && groups.some((g) => g.id === ws.orchestratorId)
}

/** Workspaces grouped by repo, in the project's repo order, newest workspace first in each. */
function byRepo(group: RepoGroup, repos: Repo[], list: Workspace[]): { repo: Repo; workspaces: Workspace[] }[] {
  const ids = [...group.repoIds, ...list.map((w) => w.repoId).filter((id) => !group.repoIds.includes(id))]
  return [...new Set(ids)]
    .map((id) => repos.find((r) => r.id === id))
    .filter((r): r is Repo => !!r)
    .map((repo) => ({ repo, workspaces: list.filter((w) => w.repoId === repo.id).sort((a, b) => b.createdAt - a.createdAt) }))
    .filter((n) => n.workspaces.length > 0)
}

/** The thread a workspace belongs to: the thread that started it, if it is still one of the project's threads. */
export function workspaceThread(ws: Workspace, chats: Chat[], orchWsId: string | undefined): Chat | undefined {
  if (!ws.threadId || !orchWsId) return undefined
  return chats.find((c) => c.id === ws.threadId && c.workspaceId === orchWsId && c.thread)
}

/** The thread a workspace belongs to and that thread's project, looked up in the whole app state as the sidebar does. */
export function owningThread(ws: Workspace, s: { groups: RepoGroup[]; workspaces: Workspace[]; chats: Chat[] }): { thread: Chat; project: RepoGroup } | undefined {
  const project = s.groups.find((g) => g.id === ws.orchestratorId)
  if (!project) return undefined
  const thread = workspaceThread(ws, s.chats, s.workspaces.find((w) => w.orchestrator && w.groupId === project.id && !w.archived)?.id)
  return thread && { thread, project }
}

/** A project's threads as the sidebar lists them: open ones newest first, then its Resolved list. None while it has no live orchestrator. */
export function listedThreads(group: RepoGroup, s: { workspaces: Workspace[]; chats: Chat[] }): Chat[] {
  const orch = s.workspaces.find((w) => w.orchestrator && w.groupId === group.id && !w.archived)
  return orch ? [...projectThreads(s.chats, orch.id, { open: true }), ...resolvedThreads(s.chats, orch.id)] : []
}

/** Every project's open threads, newest first within each project, with the orchestrator workspace that shows them. For picking one to open in a pane. */
export function openThreads(s: { groups: RepoGroup[]; workspaces: Workspace[]; chats: Chat[] }): { thread: Chat; project: RepoGroup; orchId: string }[] {
  return s.groups.flatMap((project) => {
    const orch = s.workspaces.find((w) => w.orchestrator && w.groupId === project.id && !w.archived)
    return orch ? projectThreads(s.chats, orch.id, { open: true }).map((thread) => ({ thread, project, orchId: orch.id })) : []
  })
}

/**
 * Makes a new workspace a thread's own: it shows under the thread in the sidebar, and
 * `orchestrated` is what sends the thread an update when its agent finishes.
 */
export function ownByThread(ws: Workspace, projectId: string, threadId: string | undefined) {
  ws.orchestrated = true
  ws.orchestratorId = projectId
  if (threadId) ws.threadId = threadId
}

export interface ThreadNode {
  /** The thread, or undefined for work no thread owns (started before threads, or its thread was deleted). */
  thread?: Chat
  repos: { repo: Repo; workspaces: Workspace[] }[]
}

/**
 * The sidebar tree under a project: thread › repo › workspace. Each thread owns the workspaces
 * (and so the PRs) it started. Every open thread shows, newest first, even with no open work;
 * work no thread owns comes last. Resolved threads and their work are left out, like archived
 * workspaces, except `keep` (the thread on screen, so it doesn't vanish while you read it).
 */
export function projectTree(group: RepoGroup, repos: Repo[], workspaces: Workspace[], chats: Chat[], orchWsId: string | undefined, opts: { keep?: string } = {}): ThreadNode[] {
  const all = orchWsId ? projectThreads(chats, orchWsId) : []
  const hidden = new Set(all.filter((t) => t.resolved && t.id !== opts.keep).map((t) => t.id))
  const threads = all.filter((t) => !hidden.has(t.id))
  const mine = projectWorkspaces(group, workspaces).filter((w) => !w.threadId || !hidden.has(w.threadId))
  const owned = new Map<string, Workspace[]>()
  const loose: Workspace[] = []
  for (const w of mine) {
    const t = workspaceThread(w, chats, orchWsId)
    if (t) owned.set(t.id, [...(owned.get(t.id) ?? []), w])
    else loose.push(w)
  }
  const nodes: ThreadNode[] = threads.map((thread) => ({ thread, repos: byRepo(group, repos, owned.get(thread.id) ?? []) }))
  if (loose.length) nodes.push({ repos: byRepo(group, repos, loose) })
  return nodes
}

/** Fold-key id for a thread node; `none` for work no thread owns. */
export const threadKey = (n: ThreadNode) => n.thread?.id ?? 'none'

/** Every workspace shown in a project's tree, across its threads and the work no thread owns. */
export const treeWorkspaces = (tree: ThreadNode[]): Workspace[] => tree.flatMap((n) => n.repos.flatMap((r) => r.workspaces))

/**
 * A project's Pull requests list, for reviewing: work no thread owns that has a PR (a colleague's
 * PR opened into the project, say), by repo in the tree's repo order. Those rows move out of the
 * "No thread" node; it keeps only work without a PR, and drops out once empty. PRs a thread
 * started stay under that thread only. Returns the trimmed tree alongside the list.
 */
export function projectPrs(tree: ThreadNode[], hasPr: (w: Workspace) => boolean): { prs: { repo: Repo; workspaces: Workspace[] }[]; tree: ThreadNode[] } {
  const prs: { repo: Repo; workspaces: Workspace[] }[] = []
  const rest: ThreadNode[] = []
  for (const node of tree) {
    if (node.thread) {
      rest.push(node)
      continue
    }
    const repos: ThreadNode['repos'] = []
    for (const { repo, workspaces } of node.repos) {
      const withPr = workspaces.filter(hasPr)
      const without = workspaces.filter((w) => !hasPr(w))
      if (withPr.length) prs.push({ repo, workspaces: withPr })
      if (without.length) repos.push({ repo, workspaces: without })
    }
    if (repos.length) rest.push({ ...node, repos })
  }
  return { prs, tree: rest }
}

/** Keys in Settings.sidebarCollapsed for folding the Projects section, the Repos list, a project, a thread in it, or a repo in a thread. */
export const foldKey = {
  section: 'section:projects',
  /** The Repos list below the Projects section. */
  repos: 'section:repos',
  project: (groupId: string) => `project:${groupId}`,
  projectThread: (groupId: string, threadId: string) => `project:${groupId}:thread:${threadId}`,
  projectRepo: (groupId: string, threadId: string, repoId: string) => `project:${groupId}:thread:${threadId}:${repoId}`,
  /** A project's Pull requests list, and a repo in it. */
  projectPrs: (groupId: string) => `project:${groupId}:prs`,
  projectPrsRepo: (groupId: string, repoId: string) => `project:${groupId}:prs:${repoId}`
}

/** Colors a project icon can take. `accent` follows the theme. */
export const PROJECT_COLORS: { id: string; label: string; hex: string }[] = [
  { id: 'accent', label: 'Theme accent', hex: 'var(--color-accent)' },
  { id: 'red', label: 'Red', hex: '#ef4444' },
  { id: 'orange', label: 'Orange', hex: '#f97316' },
  { id: 'amber', label: 'Amber', hex: '#f59e0b' },
  { id: 'green', label: 'Green', hex: '#22c55e' },
  { id: 'teal', label: 'Teal', hex: '#14b8a6' },
  { id: 'sky', label: 'Sky', hex: '#0ea5e9' },
  { id: 'blue', label: 'Blue', hex: '#3b82f6' },
  { id: 'violet', label: 'Violet', hex: '#8b5cf6' },
  { id: 'pink', label: 'Pink', hex: '#ec4899' },
  { id: 'slate', label: 'Gray', hex: '#94a3b8' }
]

/**
 * Telemetry tags for one agent turn. Every workspace gets choo.repo, choo.workspace and
 * choo.branch; work that belongs to a project also gets choo.project, and a thread's turns (or a
 * workspace a thread started) get choo.thread, so a backend can filter project work like any repo.
 */
export function telemetryTags(ws: Workspace, chat: Chat | undefined, s: { repos: Repo[]; groups?: RepoGroup[]; workspaces: Workspace[]; chats: Chat[] }): Record<string, string> {
  const repo = s.repos.find((r) => r.id === ws.repoId)
  const tags: Record<string, string> = { 'choo.repo': repo?.name ?? '', 'choo.workspace': ws.name, 'choo.branch': ws.branch }
  const groups = s.groups ?? []
  const group = ws.orchestrator ? groups.find((g) => g.id === ws.groupId) : groups.find((g) => g.id === ws.orchestratorId)
  if (!group) return tags
  tags['choo.project'] = group.name
  const thread = ws.orchestrator
    ? chat?.thread
      ? chat
      : undefined
    : owningThread(ws, { ...s, groups })?.thread
  if (thread) tags['choo.thread'] = thread.title
  return tags
}
