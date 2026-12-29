/**
 * One writer at a time per checkout (docs/prd/gemini-orchestrator.md). A workspace that works in
 * the repo's own checkout (in-place workspaces) shares its folder with every other in-place
 * workspace of that repo, so two agents editing or building there at once would trip over each
 * other. Orchestrator tools refuse to start or message a second writer in a checkout while one is
 * running; plan-first agents only read, so they may run alongside. Worktree workspaces each have
 * their own folder, so this never stops them. A project's extra folders (RepoGroup.folders) are
 * shared the same way: a workspace started with one holds it in its chat's additionalDirectories.
 */
import type { Chat, Workspace } from './types'

const norm = (p: string) => p.replace(/[\\/]+$/, '')
/** Whether one folder is the other or holds it. */
const overlaps = (a: string, b: string) => {
  const [x, y] = [norm(a), norm(b)]
  const inside = (p: string, q: string) => p === q || p.startsWith(`${q}/`) || p.startsWith(`${q}\\`)
  return inside(x, y) || inside(y, x)
}

/**
 * The workspace running an agent that may edit in this folder, other than `exceptId`. Project
 * folders count when one holds the other (a plugin repo inside a shared folder); with `nested`,
 * so do workspace checkouts inside or around `path`.
 */
export function writerIn(
  path: string,
  workspaces: Pick<Workspace, 'id' | 'path' | 'archived' | 'orchestrator' | 'title'>[],
  chats: Pick<Chat, 'workspaceId' | 'status' | 'planMode' | 'remote' | 'additionalDirectories'>[],
  exceptId?: string,
  nested = false
): Pick<Workspace, 'id' | 'title'> | undefined {
  const at = norm(path)
  const onPath = (p: string) => (nested ? overlaps(p, at) : norm(p) === at)
  const writing = (c: (typeof chats)[number]) => c.status === 'running' && !c.planMode && c.remote?.kind !== 'cloud'
  return workspaces.find(
    (w) =>
      w.id !== exceptId &&
      !w.archived &&
      !w.orchestrator &&
      chats.some((c) => c.workspaceId === w.id && writing(c) && (onPath(w.path) || (c.additionalDirectories ?? []).some((d) => overlaps(d, at))))
  )
}

/** The first folder among `paths` that another running agent may be editing, with that agent. */
export function firstBusy(
  paths: { path: string; name: string; nested?: boolean }[],
  workspaces: Parameters<typeof writerIn>[1],
  chats: Parameters<typeof writerIn>[2],
  exceptId?: string
): string | null {
  for (const p of paths) {
    const busy = busyReason(writerIn(p.path, workspaces, chats, exceptId, p.nested), p.name)
    if (busy) return busy
  }
  return null
}

/** Why an orchestrator may not start (or message) another writer here, or null when it may. */
export function busyReason(writer: Pick<Workspace, 'id' | 'title'> | undefined, repoName: string): string | null {
  if (!writer) return null
  return `Not sent: ${writer.title} (${writer.id}) is editing ${repoName} right now, and agents share that folder. Wait for it with wait_for_workspaces, hand this to it with message_workspace once it stops, or pass plan_first to start an agent that only reads.`
}

/** Who commits a workspace's changes. */
export type CommitRule = 'worker' | 'leave'

/** The task as the workspace's agent gets it: the orchestrator's text, then its scope and commit rule. */
export function workerTask(task: string, o: { scope?: string; commit?: CommitRule; folders?: { path: string; repos: string[] }[] }): string {
  const parts = [task.trim()]
  if (o.folders?.length)
    parts.push(
      [
        'You may also read and edit these folders outside your repo:',
        ...o.folders.map((f) => {
          const nested = f.repos.filter((r) => r !== '.')
          return `- ${f.path}${nested.length ? `: it holds separate git repos (${nested.join(', ')}); run git inside the one you changed, so each commit goes to its own repo` : f.repos.includes('.') ? ' (its own git repo)' : ' (not a git repo: nothing there to commit)'}`
        })
      ].join('\n')
    )
  const scope = o.scope?.trim()
  if (scope) parts.push(`Scope: ${scope}\nStay inside it. If the work needs changes outside it, stop and say so in your final reply instead of making them.`)
  if (o.commit === 'worker') parts.push('When the work is done and checked, commit it with a clear message and push the branch.')
  if (o.commit === 'leave') parts.push('Do not commit, push or stash. Leave your changes in the working tree for review, and list the files you changed in your final reply.')
  return parts.join('\n\n')
}
