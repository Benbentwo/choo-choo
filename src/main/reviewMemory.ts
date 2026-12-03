import type { Repo, RepoGroup, Workspace } from '@shared/types'
import { lessonsIn, lessonsPrompt, parseLessons, withLessons, type DraftChange, type ReviewMemory } from '@shared/reviewLessons'
import { redactSecrets } from '@shared/reflect'
import { groupScope, memoryPath, readMemory, repoScope, writeMemory, type Scope } from './orchestrator'
import { askHaiku } from './naming'

/**
 * The memory an AI review of this workspace uses: its project's when it's in one (its orchestratorId
 * is a project), else its repo's own orchestrator memory. See docs/prd/review-memory.md.
 */
export function reviewScope(ws: Workspace, state: { repos: Repo[]; groups?: RepoGroup[] }): { scope: Scope; kind: 'project' | 'repo'; groupId?: string } | null {
  const group = ws.orchestratorId ? state.groups?.find((g) => g.id === ws.orchestratorId) : undefined
  if (group) return { scope: groupScope(group, state.repos), kind: 'project', groupId: group.id }
  const repo = state.repos.find((r) => r.id === ws.repoId)
  return repo ? { scope: repoScope(repo), kind: 'repo' } : null
}

export function reviewMemory(ws: Workspace, state: { repos: Repo[]; groups?: RepoGroup[] }): ReviewMemory | null {
  const s = reviewScope(ws, state)
  if (!s) return null
  const text = readMemory(s.scope)
  return { kind: s.kind, name: s.scope.name, ...(s.groupId ? { groupId: s.groupId } : {}), path: memoryPath(s.scope), text, lessons: lessonsIn(text).length }
}

/**
 * Turns what the person changed in AI drafts into lessons (Haiku, no tools) and adds them to the
 * review's memory. Returns the lessons saved, none when the changes didn't say anything general.
 */
export async function learnFromReview(
  ws: Workspace,
  state: { repos: Repo[]; groups?: RepoGroup[] },
  changes: DraftChange[],
  kept: number,
  ask: (prompt: string) => Promise<Record<string, unknown> | null> = askHaiku
): Promise<{ lessons: string[]; memory: ReviewMemory | null }> {
  const s = reviewScope(ws, state)
  if (!s || !changes.length) return { lessons: [], memory: s ? reviewMemory(ws, state) : null }
  const clean = changes.map((c) => (c.kind === 'edited' ? { ...c, before: redactSecrets(c.before), after: redactSecrets(c.after), ...(c.said ? { said: c.said.map(redactSecrets) } : {}) } : { ...c, before: redactSecrets(c.before) }))
  const known = lessonsIn(readMemory(s.scope))
  const lessons = parseLessons(await ask(lessonsPrompt(clean, kept, known)))
  if (lessons.length) {
    // Read again right before writing: an orchestrator thread may have saved meanwhile.
    const current = readMemory(s.scope)
    const next = withLessons(current, lessons, new Date().toISOString().slice(0, 10))
    if (next !== current) writeMemory(s.scope, next)
  }
  return { lessons, memory: reviewMemory(ws, state) }
}
