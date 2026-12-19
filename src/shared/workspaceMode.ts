import type { Repo, Settings, Workspace, WorkspaceSource } from './types'

/**
 * In-place workspaces (experimental, docs/prd/in-place-workspaces.md): a workspace that works in the
 * repo's own checkout instead of a new git worktree, for repos that can't use worktrees (large
 * checkouts, LFS-heavy repos, tools that pin the checkout's path).
 *
 * Every decision that differs from a worktree workspace goes through this file, so that with the
 * Experimental switch off (or the repo left on "worktree") each answer is exactly the worktree one.
 */

/** Whether a new workspace in `repo` should work in place. Needs both the switch and the repo setting. */
export function newWorkspaceInPlace(settings: Pick<Settings, 'experimentalInPlace'>, repo: Pick<Repo, 'workspaceMode'>): boolean {
  return settings.experimentalInPlace === true && repo.workspaceMode === 'in-place'
}

/** In place, the checkout's own branch is used: a PR or branch source would mean switching it, which we don't do. */
export function inPlaceSourceError(source: WorkspaceSource | undefined): string | null {
  if (source?.kind === 'pr' || source?.kind === 'branch')
    return 'This project works in place, so it can\'t check out another branch or PR. Switch the checkout yourself, or set the project back to worktrees under Settings › Projects.'
  return null
}

/** Run the setup script when the workspace is made or restored. Never in place: the checkout is already set up. */
export function runsSetup(ws: Pick<Workspace, 'inPlace'>): boolean {
  return !ws.inPlace
}

/**
 * Take a git snapshot before each turn (for "revert to here"). Not in place: it runs `git add -A`
 * over the whole tree into a temporary index, which is slow on big checkouts and stores every untracked file.
 */
export function snapshotsTurns(ws: Pick<Workspace, 'inPlace'>): boolean {
  return !ws.inPlace
}

/** Revert may put files back (git reset --hard + clean). Never in place: only the conversation rewinds. */
export function revertsFiles(ws: Pick<Workspace, 'inPlace'>): boolean {
  return !ws.inPlace
}

/** Archive moves or removes the worktree folder. In place (like the orchestrator) it only closes the chats. */
export function archiveKeepsFolder(ws: Pick<Workspace, 'inPlace' | 'orchestrator'>): boolean {
  return !!ws.orchestrator || !!ws.inPlace
}

/** Name the git branch after the first prompt. Never in place: the branch belongs to the person's checkout. */
export function renamesBranch(ws: Pick<Workspace, 'inPlace'>): boolean {
  return !ws.inPlace
}

/** Delete the branch when the workspace is archived or deleted. Never in place, for the same reason. */
export function deletesBranch(ws: Pick<Workspace, 'inPlace'>): boolean {
  return !ws.inPlace
}

/**
 * Show PR status, PR buttons and the PR tab. Worktree workspaces keep today's rules (decided elsewhere);
 * in place, only when the repo is on GitHub.
 */
export function showsPrUi(ws: Pick<Workspace, 'inPlace'>, repo: Pick<Repo, 'githubOwner'> | undefined): boolean {
  return !ws.inPlace || !!repo?.githubOwner
}

/** Operations that rewrite the checkout's history or move its files (stacks, cloud handoff, PR follow). */
export function inPlaceRefusal(ws: Pick<Workspace, 'inPlace'>, what: string): string | null {
  return ws.inPlace ? `${what} isn't available in an in-place workspace: it would change your checkout's branch or files.` : null
}
