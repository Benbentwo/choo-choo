import type { Chat, Repo, RepoGroup, Workspace } from './types'

/**
 * Home's "Pick up where you left off": the project threads and workspaces you were in most recently,
 * newest first. See docs/prd/home-recent.md.
 */

/** The newest message of a chat: when, its plain-text start, and who wrote it. */
export interface ChatActivity {
  ts: number
  snippet: string
  from: 'you' | 'claude'
}

export interface RecentItem {
  kind: 'workspace' | 'thread'
  /** Workspace id, or the thread's chat id. */
  id: string
  workspaceId: string
  /** The chat to open: the thread itself, or the workspace's most recently active chat. */
  chatId: string
  title: string
  /** Project (group) or repo name. */
  where?: string
  lastActive: number
  snippet: string
  from?: 'you' | 'claude'
  /** For a workspace: the repo, for its PR. */
  repoId?: string
  /** For a workspace a project thread started: that thread's chat id. */
  threadId?: string
}

export const RECENT_DAYS = 14

/** Chats whose activity counts: not review chats, which the Review tab shows. */
const counts = (c: Chat) => !c.review

/**
 * Recently active workspaces (not archived, not orchestrators) and unresolved project threads,
 * newest first, from the last `days` days. A workspace a listed thread started is left out: the
 * thread's row shows it and its PR. Its activity still counts toward the thread's place in the list.
 */
export function recentWork(
  input: { workspaces: Workspace[]; chats: Chat[]; repos: Repo[]; groups: RepoGroup[]; activity: Record<string, ChatActivity> },
  now = Date.now(),
  opts: { limit?: number; days?: number } = {}
): RecentItem[] {
  const { workspaces, chats, repos, groups, activity } = input
  const since = now - (opts.days ?? RECENT_DAYS) * 86_400_000
  const hidden = new Set(repos.filter((r) => r.hidden).map((r) => r.id))
  const repoName = (id: string) => repos.find((r) => r.id === id)?.name
  const groupOf = (ws: Workspace) => (ws.groupId ? groups.find((g) => g.id === ws.groupId) : groups.find((g) => g.repoIds.includes(ws.repoId)))
  // A workspace a project thread started belongs to that project; any other one is shown by its repo.
  const threadWs = (id: string) => workspaces.find((w) => chats.some((c) => c.id === id && c.workspaceId === w.id))
  const out: RecentItem[] = []
  for (const ws of workspaces) {
    if (ws.archived || hidden.has(ws.repoId)) continue
    if (ws.orchestrator) {
      for (const c of chats) {
        if (c.workspaceId !== ws.id || !c.thread || c.resolved) continue
        const a = activity[c.id]
        if (!a) continue
        out.push({ kind: 'thread', id: c.id, workspaceId: ws.id, chatId: c.id, title: c.title, where: groupOf(ws)?.name ?? repoName(ws.repoId), lastActive: a.ts, snippet: a.snippet, from: a.from })
      }
      continue
    }
    let best: { chat: Chat; a: ChatActivity } | null = null
    for (const c of chats) {
      if (c.workspaceId !== ws.id || !counts(c)) continue
      const a = activity[c.id]
      if (a && (!best || a.ts > best.a.ts)) best = { chat: c, a }
    }
    if (!best || best.a.ts < since) continue
    const owner = ws.threadId ? threadWs(ws.threadId) : undefined
    out.push({ kind: 'workspace', id: ws.id, workspaceId: ws.id, chatId: best.chat.id, title: ws.title, where: (owner && groupOf(owner)?.name) ?? repoName(ws.repoId), threadId: ws.threadId, lastActive: best.a.ts, snippet: best.a.snippet, from: best.a.from, repoId: ws.repoId })
  }
  // A thread's own workspaces show inside its row (with their PRs), not again on their own, and their
  // activity moves the thread up.
  for (const t of out) if (t.kind === 'thread') for (const w of out) if (w.threadId === t.id) t.lastActive = Math.max(t.lastActive, w.lastActive)
  const threads = new Set(out.filter((i) => i.kind === 'thread' && i.lastActive >= since).map((i) => i.id))
  const kept = out.filter((i) => i.lastActive >= since && !(i.kind === 'workspace' && i.threadId && threads.has(i.threadId)))
  kept.sort((a, b) => b.lastActive - a.lastActive)
  return kept.slice(0, opts.limit ?? 10)
}

/** A Slack thread or Notion page that mentions you, found with the person's own MCP connectors. */
export interface Mention {
  source: 'slack' | 'notion'
  title: string
  url: string
  /** Channel or database/page parent, e.g. #web-team or Roadmap. */
  where?: string
  /** Who mentioned you or last edited. */
  who?: string
  /** When, in ms. */
  at?: number
}

/**
 * The first message of a project thread started from a mention. Its first line is the mention's
 * summary, so the thread takes that as its title; the agent reads the link with its own connectors.
 */
export function mentionThreadPrompt(m: Mention): string {
  const app = m.source === 'slack' ? 'Slack' : 'Notion'
  const what = m.source === 'slack' ? 'Slack thread' : 'Notion page'
  return [
    m.title,
    [m.where, m.who].filter(Boolean).join(' · '),
    `This ${what} mentions me: ${m.url}`,
    `Read it with your ${app} tools, tell me what's being asked, and suggest how this project should handle it. Don't start work or reply in ${app} until I say so.`
  ]
    .filter(Boolean)
    .join('\n')
}

export interface MentionsResult {
  items: Mention[]
  /** When this list was fetched. */
  at: number
  /** Which sources the agent had tools for; empty when neither Slack nor Notion is connected in Claude Code. */
  sources: ('slack' | 'notion')[]
  error?: string
}

/** Pulls the mention list out of the agent's JSON reply, dropping anything malformed or not a Slack/Notion link. */
export function parseMentions(json: unknown, now = Date.now()): { items: Mention[]; sources: ('slack' | 'notion')[] } {
  const o = (json && typeof json === 'object' ? json : {}) as { items?: unknown; sources?: unknown }
  const sources = (Array.isArray(o.sources) ? o.sources : []).filter((s): s is 'slack' | 'notion' => s === 'slack' || s === 'notion')
  const items: Mention[] = []
  for (const raw of Array.isArray(o.items) ? o.items : []) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const source = r.source === 'slack' || r.source === 'notion' ? r.source : null
    const url = typeof r.url === 'string' ? r.url.trim() : ''
    const title = typeof r.title === 'string' ? r.title.trim() : ''
    if (!source || !title || !/^https:\/\//.test(url)) continue
    let host = ''
    try {
      host = new URL(url).hostname
    } catch {
      continue
    }
    // The domain itself or a subdomain of it: evilslack.com is not slack.com.
    const on = (...domains: string[]) => domains.some((d) => host === d || host.endsWith(`.${d}`))
    if (source === 'slack' && !on('slack.com')) continue
    if (source === 'notion' && !on('notion.so', 'notion.site')) continue
    const at = typeof r.at === 'string' ? Date.parse(r.at) : typeof r.at === 'number' ? r.at : NaN
    items.push({
      source,
      title: title.slice(0, 160),
      url,
      where: typeof r.where === 'string' && r.where.trim() ? r.where.trim().slice(0, 60) : undefined,
      who: typeof r.who === 'string' && r.who.trim() ? r.who.trim().slice(0, 60) : undefined,
      at: Number.isFinite(at) && at <= now + 60_000 ? at : undefined
    })
  }
  items.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
  return { items: items.slice(0, 8), sources }
}
