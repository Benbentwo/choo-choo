/**
 * What the Claude Duet dispatcher's tools do inside Choo Choo (the DuetHost in shared/duet.ts).
 * Everything it can reach is filtered through the repo allowlist in Settings › Integrations.
 */
import type { Chat, RepoGroup, Workspace } from '@shared/types'
import { normalizeDuet, repoAllowed, type DuetAction, type DuetHost, type DuetOverview, type DuetSettings, type DuetWorkspace } from '@shared/duet'
import { projectThreads, routerChat } from '@shared/projects'
import * as store from './store'
import { lastAssistantText, transcript } from './orchestrator'

/** At most this many workspaces the dispatcher started run at once. */
export const MAX_DUET_RUNNING = 3

export interface DuetDeps {
  createWorkspace(repoId: string): Promise<{ workspace: Workspace; chat: Chat }>
  /** Starts a turn in a fresh chat. */
  sendToChat(chat: Chat, text: string): void
  /** A message as if the person typed it: steers or queues when the chat is busy, reopens resolved threads. */
  sendFromPerson(chat: Chat, text: string): void | Promise<void>
  /** The project's orchestrator workspace and chat, made if missing. */
  openProject(groupId: string): Promise<{ workspace: Workspace; chat: Chat }>
  pendingChatIds(): Set<string>
  approve(action: DuetAction): Promise<boolean>
  started(ws: Workspace, task: string): void
  changed(): void
}

const clip = (s: string, n: number) => {
  s = s.trim()
  return s.length > n ? `${s.slice(0, n)}…` : s
}

const settings = (): DuetSettings => normalizeDuet(store.get().settings.duet)

const repoOk = (s: DuetSettings, repoId: string) => repoAllowed(s, store.get().repos.find((r) => r.id === repoId))

function chatsOf(wsId: string) {
  return store.get().chats.filter((c) => c.workspaceId === wsId)
}

function mainChat(ws: Workspace): Chat | undefined {
  const chats = chatsOf(ws.id)
  return chats.find((c) => !c.review) ?? chats[0]
}

function wsStatus(ws: Workspace, pending: Set<string>): string {
  const chats = chatsOf(ws.id)
  if (chats.some((c) => pending.has(c.id))) return 'needs-approval'
  if (chats.some((c) => c.status === 'running')) return 'running'
  if (chats.some((c) => c.remote?.kind === 'cloud')) return 'in-cloud'
  if (chats.some((c) => c.status === 'error')) return 'error'
  return 'idle'
}

const chatStatus = (c: Chat, pending: Set<string>) => (pending.has(c.id) ? 'needs-approval' : c.status)

/** Projects whose every repo is in the allowlist. */
function allowedGroups(s: DuetSettings): RepoGroup[] {
  const st = store.get()
  if (!st.settings.experimentalProjects) return []
  return (st.groups ?? []).filter((g) => g.repoIds.length && g.repoIds.every((id) => repoOk(s, id)))
}

const orchestratorOf = (groupId: string) => store.get().workspaces.find((w) => w.orchestrator && w.groupId === groupId)

function projectOfThread(thread: Chat): RepoGroup | undefined {
  const ws = store.get().workspaces.find((w) => w.id === thread.workspaceId)
  return ws?.groupId ? store.get().groups?.find((g) => g.id === ws.groupId) : undefined
}

export function makeDuetHost(deps: DuetDeps): DuetHost {
  const workspaces = (s: DuetSettings) => store.get().workspaces.filter((w) => !w.archived && !w.orchestrator && repoOk(s, w.repoId))

  const summary = (ws: Workspace, pending: Set<string>): DuetWorkspace => {
    const st = store.get()
    const thread = ws.threadId ? st.chats.find((c) => c.id === ws.threadId) : undefined
    const chat = mainChat(ws)
    const last = chat ? clip(lastAssistantText(chat.id), 600) : ''
    return {
      id: ws.id,
      title: ws.title,
      repo: st.repos.find((r) => r.id === ws.repoId)?.name ?? '',
      branch: ws.branch,
      status: wsStatus(ws, pending),
      ...(thread ? { thread: thread.title, project: projectOfThread(thread)?.name } : {}),
      ...(ws.prNumber ? { pr: ws.prNumber } : {}),
      ...(last ? { lastMessage: last } : {})
    }
  }

  const overview = (): DuetOverview => {
    const s = settings()
    const st = store.get()
    const pending = deps.pendingChatIds()
    return {
      projects: allowedGroups(s).map((g) => {
        const orch = orchestratorOf(g.id)
        return {
          id: g.id,
          name: g.name,
          repos: g.repoIds.map((id) => st.repos.find((r) => r.id === id)?.name ?? id),
          threads: orch
            ? projectThreads(st.chats, orch.id, { open: true }).map((c) => {
                const last = clip(lastAssistantText(c.id), 300)
                return { id: c.id, title: c.title, status: chatStatus(c, pending), ...(last ? { lastMessage: last } : {}) }
              })
            : []
        }
      }),
      repos: st.repos.filter((r) => repoAllowed(s, r)).map((r) => ({ id: r.id, name: r.name })),
      workspaces: workspaces(s).map((w) => summary(w, pending))
    }
  }

  const findThread = (id: string): Chat | undefined => {
    const s = settings()
    const groups = new Set(allowedGroups(s).map((g) => g.id))
    const chat = store.get().chats.find((c) => c.id === id && c.thread)
    const project = chat && projectOfThread(chat)
    return chat && project && groups.has(project.id) ? chat : undefined
  }

  return {
    settings,
    overview,
    approve: (a) => deps.approve(a),
    async sendToProject(projectId, text) {
      const g = allowedGroups(settings()).find((x) => x.id === projectId)
      if (!g) throw new Error('That project is not one the dispatcher may use.')
      const { chat } = await deps.openProject(g.id)
      await deps.sendFromPerson(chat, text)
      deps.changed()
      return `Sent to the project chat of ${g.name}. It routes the request to a thread; call overview or read("${g.id}") later to see where it went.`
    },
    async sendToThread(threadId, text) {
      const chat = findThread(threadId)
      if (!chat) throw new Error('That thread is not one the dispatcher may use.')
      await deps.sendFromPerson(chat, text)
      deps.changed()
      return `Sent to the thread "${chat.title}".`
    },
    async startWorkspace(repoId, req) {
      const s = settings()
      if (!repoOk(s, repoId)) throw new Error('That repo is not one the dispatcher may use.')
      const st = store.get()
      const running = st.workspaces.filter((w) => w.duetStarted && !w.archived && st.chats.some((c) => c.workspaceId === w.id && c.status === 'running')).length
      if (running >= MAX_DUET_RUNNING) throw new Error(`${running} workspaces you started are still running. Wait for one to finish.`)
      const { workspace, chat } = await deps.createWorkspace(repoId)
      workspace.duetStarted = true
      if (req.title) {
        workspace.title = req.title
        workspace.named = true
      }
      if (req.planFirst) chat.planMode = true
      store.save()
      deps.sendToChat(chat, req.task)
      deps.started(workspace, req.task)
      deps.changed()
      return summary(workspace, deps.pendingChatIds())
    },
    async messageWorkspace(workspaceId, text) {
      const ws = workspaces(settings()).find((w) => w.id === workspaceId)
      const chat = ws && mainChat(ws)
      if (!ws || !chat) throw new Error('That workspace is not one the dispatcher may use.')
      await deps.sendFromPerson(chat, text)
      deps.changed()
      return `Sent to ${ws.title}.`
    },
    read(id, last) {
      const s = settings()
      const pending = deps.pendingChatIds()
      const group = allowedGroups(s).find((g) => g.id === id)
      if (group) {
        const orch = orchestratorOf(group.id)
        const chat = orch && routerChat(store.get().chats, orch.id)
        if (!chat) return `# Project ${group.name}\nNo messages yet.`
        return `# Project chat: ${group.name} (${chatStatus(chat, pending)})\n\n${transcript(store.chatItems(chat.id), last)}`
      }
      const thread = findThread(id)
      if (thread) return `# Thread: ${thread.title} (${chatStatus(thread, pending)})\n\n${transcript(store.chatItems(thread.id), last)}`
      const ws = workspaces(s).find((w) => w.id === id || w.name === id)
      const chat = ws && mainChat(ws)
      if (ws && chat) return `# Workspace: ${ws.title} (${ws.branch}) ${wsStatus(ws, pending)}\n\n${transcript(store.chatItems(chat.id), last)}`
      return undefined
    }
  }
}
