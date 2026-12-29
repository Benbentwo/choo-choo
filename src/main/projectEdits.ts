/**
 * Edits to projects that other parts of the app show by name: which project and thread a workspace
 * belongs to, and what projects and threads are called. Each one ends with `changed()`, which tells
 * the window and, through it, add-ons (addonHost.appEvent). Kept out of index.ts so it can be tested.
 */
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { MODEL_IDS } from '@shared/models'
import { cleanRoleModels } from '@shared/roleModels'
export { MODEL_IDS }
import type { Chat, RepoGroup, Workspace } from '@shared/types'
import * as store from './store'

export interface Deps {
  /** Tells the window, and add-ons, that state changed. */
  changed(): void
  /** Puts a resolved thread back in the sidebar. */
  reopenThread(thread: Chat): void
  /** A thread lost work: it may be done now. */
  checkThreadResolve(threadId: string): void
}

export const EFFORT_IDS = ['low', 'medium', 'high', 'xhigh', 'max'] as const

// Opens a workspace in a project (or takes it out of one with null): it moves under the project in the
// sidebar, with no thread, and AI reviews there use the project's memory. A repo the project lacks is added.
// `threadId` (one of the project's threads, or null for none) also hands it to that thread, as take_workspace does.
export function setWorkspaceProject(deps: Deps, ws: Workspace, groupId: string | null, threadId?: string | null): Workspace {
  if (ws.orchestrator) throw new Error("An orchestrator's workspace can't move to a project.")
  const s = store.get()
  if (groupId) {
    const g = s.groups?.find((x) => x.id === groupId)
    if (!g) throw new Error('Unknown project')
    let thread: Chat | undefined
    if (threadId) {
      const orch = s.workspaces.find((w) => w.orchestrator && w.groupId === g.id && !w.archived)
      thread = s.chats.find((c) => c.id === threadId && c.thread && c.workspaceId === orch?.id)
      if (!thread) throw new Error('That thread is not in this project')
    }
    const was = ws.threadId
    if (!g.repoIds.includes(ws.repoId)) g.repoIds.push(ws.repoId)
    if (ws.orchestratorId !== g.id) ws.threadId = undefined
    ws.orchestratorId = g.id
    if (threadId !== undefined) ws.threadId = thread?.id
    // A resolved thread hides its work; taking new work brings it back.
    if (thread?.resolved) deps.reopenThread(thread)
    if (was && was !== ws.threadId) deps.checkThreadResolve(was)
  } else if (ws.orchestratorId && s.groups?.some((g) => g.id === ws.orchestratorId)) {
    const was = ws.threadId
    ws.orchestratorId = undefined
    ws.threadId = undefined
    if (was) deps.checkThreadResolve(was)
    ws.orchestrated = undefined
  }
  store.save()
  deps.changed()
  return ws
}

export function saveGroup(deps: Pick<Deps, 'changed'>, input: { id?: string; name: string; repoIds: string[]; icon?: string; color?: string; models?: unknown; folders?: unknown }): RepoGroup {
  const s = store.get()
  const name = String(input?.name ?? '').trim()
  const known = new Set(s.repos.map((r) => r.id))
  const repoIds = [...new Set((input?.repoIds ?? []).filter((id) => known.has(id)))]
  if (!name) throw new Error('Give the project group a name')
  if (!repoIds.length) throw new Error('Pick at least one repository')
  s.groups ??= []
  if (s.groups.some((g) => g.name.toLowerCase() === name.toLowerCase() && g.id !== input.id)) throw new Error(`There is already a project group called ${name}`)
  let group = input.id ? s.groups.find((g) => g.id === input.id) : undefined
  if (input.id && !group) throw new Error('Unknown project group')
  if (!group) {
    group = { id: randomUUID(), name, repoIds, createdAt: Date.now() }
    s.groups.push(group)
  } else {
    group.name = name
    group.repoIds = repoIds
  }
  // Short names only; the renderer falls back to the orchestrator mark for anything it doesn't know.
  const icon = typeof input.icon === 'string' && /^[a-z0-9-]{1,40}$/.test(input.icon) ? input.icon : undefined
  const color = typeof input.color === 'string' && /^[a-z]{1,20}$/.test(input.color) ? input.color : undefined
  if (input.icon !== undefined) group.icon = icon
  if (input.color !== undefined) group.color = color
  if (input.models !== undefined) {
    const models = cleanRoleModels(input.models, MODEL_IDS, EFFORT_IDS)
    group.models = Object.keys(models).length ? models : undefined
  }
  if (input.folders !== undefined) {
    const folders = projectFolders(input.folders)
    group.folders = folders.length ? folders : undefined
  }
  const orch = s.workspaces.find((w) => w.orchestrator && w.groupId === group.id)
  if (orch) orch.title = name
  store.save()
  deps.changed()
  return group
}

/** The name the person typed for a chat. Only a thread's name shows outside its own tab, so only that is announced. */
export function renameChat(deps: Pick<Deps, 'changed'>, chat: Chat, title: string) {
  const t = title.replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!t || t === chat.title) return
  chat.title = t
  store.save()
  if (chat.thread) deps.changed()
}

/** A project's extra folders as saved: absolute paths, no duplicates, at most 20. */
export function projectFolders(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  const out: string[] = []
  for (const f of input) {
    if (typeof f !== 'string') continue
    const p = f.trim().replace(/[\\/]+$/, '')
    if (!p || !isAbsolute(p) || out.includes(p)) continue
    out.push(p)
  }
  return out.slice(0, 20)
}
