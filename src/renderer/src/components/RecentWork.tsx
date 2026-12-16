import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { Repo, RepoGroup, Workspace } from '@shared/types'
import { mentionThreadPrompt, recentWork, type ChatActivity, type Mention, type MentionsResult, type RecentItem } from '@shared/homeRecent'
import { useStore, ago, newWorkspace, refreshState, reportError } from '../store'
import { Menu, type MenuItem } from './Menu'
import { ProjectIcon } from './ProjectIcon'
import { usePrState } from '../prState'
import { IconBranch, IconOrchestrator, IconRefresh } from '../icons'

/**
 * Home: "Pick up where you left off" (your most recent project threads and workspaces, with their
 * last message and PR) and, when turned on, the Slack threads and Notion pages that mention you.
 * See docs/prd/home-recent.md.
 */

const chip = 'inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-[10.5px] leading-[18px] whitespace-nowrap'
const btn = 'shrink-0 rounded-md border border-line px-2 py-0.5 text-[11.5px] text-muted hover:bg-hover hover:text-fg disabled:opacity-40'

/** "5m ago", or "just now". */
const since = (ts: number) => (ago(ts) === 'now' ? 'just now' : `${ago(ts)} ago`)

function open(item: { workspaceId: string; chatId: string }) {
  const st = useStore.getState()
  st.setActiveChat(item.workspaceId, item.chatId)
  st.selectWorkspace(item.workspaceId)
}

/** Each chat's newest message, reloaded when a chat starts, stops, or gets a new reply. */
function useChatActivity(): Record<string, ChatActivity> | null {
  const [activity, setActivity] = useState<Record<string, ChatActivity> | null>(null)
  const key = useStore((s) => s.chats.map((c) => `${c.id}:${c.status}:${c.unread ? 1 : 0}:${c.title}`).join(','))
  useEffect(() => {
    let live = true
    const t = setTimeout(() => void window.api.chatActivity().then((a) => live && setActivity(a), () => {}), 150)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [key])
  return activity
}

/** The PR of a workspace and where it stands. `compact` (several in a thread's row) shows only the number, colored by state. */
function PrChip({ ws, repo, compact }: { ws: Workspace; repo: Repo | undefined; compact?: boolean }) {
  const pr = usePrState(ws, repo, true)
  if (!pr) return null
  const [label, cls] =
    pr.state === 'MERGED'
      ? ['Merged', 'bg-violet-400/15 text-violet-400']
      : pr.state === 'CLOSED'
        ? ['Closed', 'bg-raised text-muted']
        : pr.isDraft
          ? ['Draft', 'bg-raised text-muted']
          : pr.reviewDecision === 'APPROVED'
            ? ['Approved', 'bg-add/15 text-add']
            : pr.reviewDecision === 'CHANGES_REQUESTED'
              ? ['Changes requested', 'bg-del/15 text-del']
              : ['Open', 'bg-add/15 text-add']
  return (
    <button className={`${chip} ${cls} hover:underline`} title={`${pr.title} · ${label}\nOpen #${pr.number} on GitHub`} onClick={(e) => (e.stopPropagation(), void window.api.openExternal(pr.url))}>
      #{pr.number}
      {compact ? null : ` · ${label}`}
    </button>
  )
}

function Row({ item, first }: { item: RecentItem; first: boolean }) {
  // useShallow compares only top-level values: return store arrays as they are, never a list built here,
  // or every call looks new and React re-renders forever (error 185).
  const { ws, repo, workspaces, repos, asking, working, unread } = useStore(
    useShallow((s) => {
      const ws = s.workspaces.find((w) => w.id === item.workspaceId)
      const repo = ws && s.repos.find((r) => r.id === ws.repoId)
      const threadWork = item.kind === 'thread' ? s.workspaces.filter((w) => w.threadId === item.chatId && !w.archived) : []
      const own = new Set(item.kind === 'thread' ? threadWork.map((w) => w.id) : [item.workspaceId])
      let asking = false
      let working = false
      let unread = false
      for (const c of s.chats) {
        if (c.id !== item.chatId && !(own.has(c.workspaceId) && !c.review)) continue
        if ((s.permissions[c.id]?.length ?? 0) > 0) asking = true
        if (c.status === 'running') working = true
        if (c.unread) unread = true
      }
      return { ws, repo, workspaces: s.workspaces, repos: s.repos, asking, working, unread }
    })
  )
  const threadWork = useMemo(
    () => (item.kind === 'thread' ? workspaces.filter((w) => w.threadId === item.chatId && !w.archived) : []),
    [workspaces, item.kind, item.chatId]
  )
  return (
    <button data-testid="recent-row" onClick={() => open(item)} className={`group flex w-full items-start gap-3 px-3.5 py-2.5 text-left hover:bg-hover ${first ? '' : 'border-t border-line'}`}>
      <span className="mt-0.5 text-muted">{item.kind === 'thread' ? <IconOrchestrator width={15} height={15} /> : <IconBranch width={15} height={15} />}</span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{item.title}</span>
          {asking ? (
            <span className={`${chip} bg-accent/15 text-accent`}>Needs you</span>
          ) : working ? (
            <span className={`${chip} bg-raised text-muted`}>
              <span className="h-2 w-2 animate-spin rounded-full border border-faint border-t-accent" /> Working
            </span>
          ) : unread ? (
            <span className={`${chip} bg-[#60a5fa]/15 text-[#60a5fa]`}>New reply</span>
          ) : null}
          {ws && item.kind === 'workspace' && <PrChip ws={ws} repo={repo} />}
          {threadWork.slice(0, 3).map((w) => (
            <PrChip key={w.id} ws={w} repo={repos.find((r) => r.id === w.repoId)} compact />
          ))}
          <span className="flex-1" />
          {item.where && <span className={`${chip} bg-raised text-muted`}>{item.where}</span>}
          <span className="w-8 shrink-0 text-right text-[11.5px] text-faint">{ago(item.lastActive)}</span>
        </span>
        {item.snippet && (
          <span className="mt-0.5 block truncate text-[12px] text-faint">
            <span className="text-muted">{item.from === 'you' ? 'You' : 'Claude'}:</span> {item.snippet}
          </span>
        )}
      </span>
    </button>
  )
}

/** Recent threads and workspaces, newest first. Hidden when there are none. */
export function RecentWork() {
  const { workspaces, chats, repos, groups, homeRecent, homeMentions } = useStore(
    useShallow((s) => ({
      workspaces: s.workspaces,
      chats: s.chats,
      repos: s.repos,
      groups: s.groups,
      homeRecent: s.settings.homeRecent,
      homeMentions: s.settings.homeMentions
    }))
  )
  const activity = useChatActivity()
  const [more, setMore] = useState(false)
  const items = useMemo(
    () => (activity ? recentWork({ workspaces, chats, repos, groups, activity }, Date.now(), { limit: 10 }) : []),
    [activity, workspaces, chats, repos, groups]
  )
  if (homeRecent === false) return null
  if (!items.length && !homeMentions) return null
  const shown = more ? items : items.slice(0, 5)
  return (
    <div className="mb-6" data-testid="recent-work">
      {items.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-line bg-panel">
          <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
            <span className="font-semibold">Pick up where you left off</span>
            <span className="flex-1" />
            {items.length > 5 && (
              <button className={btn} onClick={() => setMore(!more)}>
                {more ? 'Show fewer' : `Show ${items.length - 5} more`}
              </button>
            )}
          </div>
          {shown.map((it, i) => (
            <Row key={it.id} item={it} first={i === 0} />
          ))}
        </div>
      )}
      <Mentions />
    </div>
  )
}

function SourceMark({ source }: { source: Mention['source'] }) {
  return (
    <span className={`grid h-[22px] w-[22px] shrink-0 place-items-center rounded-md text-[11px] font-bold ${source === 'slack' ? 'bg-[#e01e5a]/15 text-[#e01e5a]' : 'bg-fg/10 text-fg'}`} title={source === 'slack' ? 'Slack' : 'Notion'}>
      {source === 'slack' ? '#' : 'N'}
    </span>
  )
}

/** Where a new workspace from a mention should go: the repo you worked in last, else the first one. */
function defaultRepo(): string | undefined {
  const st = useStore.getState()
  const visible = (id: string) => st.repos.some((r) => r.id === id && !r.hidden)
  const recent = [...st.workspaces].filter((w) => !w.archived && !w.orchestrator && visible(w.repoId)).sort((a, b) => b.createdAt - a.createdAt)[0]
  return recent?.repoId ?? st.repos.find((r) => !r.hidden)?.id
}

function startFrom(m: Mention) {
  const repoId = defaultRepo()
  if (!repoId) return useStore.getState().set({ modal: 'create' })
  useStore.getState().set({
    draftSource: {
      source: m.source === 'slack' ? { kind: 'slack', url: m.url } : { kind: 'notion', id: m.url },
      title: m.title,
      detail: [m.where, m.who].filter(Boolean).join(' · ')
    }
  })
  newWorkspace(repoId)
}

/** Starts a new thread in a project with the mention as its first message, and opens it. */
async function startInProject(m: Mention, groupId: string) {
  try {
    const { workspace } = await window.api.openGroupOrchestrator(groupId)
    const chat = await window.api.createChat(workspace.id)
    await refreshState()
    useStore.getState().setActiveChat(workspace.id, chat.id)
    useStore.getState().selectWorkspace(workspace.id)
    await window.api.sendMessage(chat.id, mentionThreadPrompt(m))
  } catch (e) {
    reportError(e)
  }
}

/** "Open in project": a menu of projects; picking one starts a thread there about the mention. */
function ProjectButton({ m, groups }: { m: Mention; groups: RepoGroup[] }) {
  const [menu, setMenu] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const items: MenuItem[] = [{ kind: 'label', label: 'New thread in' }, ...groups.map((g): MenuItem => ({ label: g.name, icon: <ProjectIcon group={g} />, onClick: () => void startInProject(m, g.id) }))]
  return (
    <>
      <button ref={ref} className={btn} data-testid="mention-project" onClick={() => setMenu(true)} title="Start a thread in a project whose agent reads this with your Slack or Notion tools">
        Open in project
      </button>
      {menu && <Menu anchor={ref.current} items={items} onClose={() => setMenu(false)} />}
    </>
  )
}

/** The Slack and Notion row: off until turned on here or in Settings › General. */
function Mentions() {
  const { on, experimentalProjects, groups } = useStore(
    useShallow((s) => ({
      on: !!s.settings.homeMentions,
      experimentalProjects: !!s.settings.experimentalProjects,
      groups: s.groups
    }))
  )
  const [res, setRes] = useState<MentionsResult | null>(null)
  const [loading, setLoading] = useState(false)
  const load = (force: boolean) => {
    setLoading(true)
    void window.api
      .homeMentions(force)
      .then(setRes, reportError)
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    if (on) load(false)
  }, [on])
  const turnOn = () => void window.api.saveSettings({ homeMentions: true }).then((settings) => useStore.getState().set({ settings }), reportError)
  if (!on) {
    return (
      <button className="mt-2 text-[12px] text-faint hover:text-fg" onClick={turnOn} title="Uses the Slack and Notion connectors Claude Code already has, read only. Runs a short Haiku search when Home opens, at most every 15 minutes.">
        Also show Slack and Notion mentions…
      </button>
    )
  }
  const items = res?.items ?? []
  const projects = experimentalProjects ? groups : []
  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-line bg-panel" data-testid="mentions">
      <div className="flex items-center gap-2.5 border-b border-line px-3.5 py-2.5">
        <span className="font-semibold">Mentioned in Slack and Notion</span>
        {res && !loading && <span className="text-[12px] text-faint">checked {since(res.at)}</span>}
        <span className="flex-1" />
        <button className={btn} disabled={loading} onClick={() => load(true)} title="Look again now">
          <span className="inline-flex items-center gap-1">
            <IconRefresh width={11} height={11} className={loading ? 'animate-spin' : ''} /> {loading ? 'Looking…' : 'Refresh'}
          </span>
        </button>
      </div>
      {!res && loading && <div className="px-4 py-3 text-[12px] text-muted">Asking Claude Code to look through your Slack and Notion…</div>}
      {res?.error && <div className="px-4 py-3 text-[12px] text-del">Couldn't check: {res.error}</div>}
      {res && !res.error && !res.sources.length && !items.length && (
        <div className="px-4 py-3 text-[12px] text-muted">Claude Code has no Slack or Notion tools yet. Connect them in Claude's connectors, or add an MCP server in Settings › MCP servers.</div>
      )}
      {res && !res.error && res.sources.length > 0 && !items.length && <div className="px-4 py-3 text-[12px] text-muted">Nothing new mentions you in the last 3 days.</div>}
      {items.map((m, i) => (
        <div key={m.url} data-testid="mention-row" className={`flex items-center gap-3 px-3.5 py-2.5 ${i ? 'border-t border-line' : ''}`}>
          <SourceMark source={m.source} />
          <div className="min-w-0 flex-1">
            <button className="block max-w-full truncate text-left font-medium hover:underline" title={m.url} onClick={() => void window.api.openExternal(m.url)}>
              {m.title}
            </button>
            <div className="truncate text-[12px] text-faint">{[m.where, m.who, m.at ? since(m.at) : null].filter(Boolean).join(' · ')}</div>
          </div>
          {projects.length > 0 && <ProjectButton m={m} groups={projects} />}
          <button className={btn} onClick={() => startFrom(m)} title="Open a new workspace whose agent reads this with your Slack or Notion tools">
            Start workspace
          </button>
        </div>
      ))}
    </div>
  )
}
