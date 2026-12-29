# PRD: In-place workspaces (experimental)

| | |
|---|---|
| Status | In progress (prototype, behind an Experimental switch) |
| Owner | Ben |
| Requested by | Ben, 2026-12-18 |
| Last updated | 2026-12-19 |

## Problem

Every Choo Choo workspace is a new git worktree on a new branch. Some repos can't work that way: very large checkouts where a second copy costs hundreds of gigabytes, repos heavy on Git LFS, and toolchains that pin the checkout's absolute path or keep caches next to it. People with those repos can't use Choo Choo for them at all, and pointing today's app at the main checkout would be unsafe: each turn snapshots the whole tree with `git add -A`, and "revert to here" runs `git reset --hard` and `git clean -fd`.

> "If we were to build this, we would want it to be a feature flag for pretty much all of this, because I'm not sure that most people would want this."

## Goals

- A project can choose to have its workspaces work in its own checkout, on whatever branch is checked out.
- Choo Choo never runs a destructive git command (reset, clean, branch rename or delete, worktree move or remove) against that checkout.
- Off by default, behind an Experimental switch. With the switch off, or a project left on worktrees, nothing changes.

## Non-goals

- Locking the checkout so two agents can't edit it at once (a later, separate switch).
- Switching branches or checking out PRs in place.
- Remote hosts, other agent apps, or listing sessions from elsewhere (later pieces, each behind its own switch).

## User experience

1. Settings › Projects › **In-place workspaces (experimental)**: off by default.
2. Once on, each project in the list below gets **New workspaces**: "New worktree and branch" (default) or "In place, in this checkout".
3. New workspace in an in-place project opens at once: no worktree, no branch, no setup script. Its branch is whatever the checkout is on; Changes shows what changed since the workspace started.
4. Revert to a message rewinds only the conversation, with a note that files were left as they are.
5. Archive closes the chats and leaves the folder and branch alone (as the orchestrator does). Restore just reopens it.
6. PR buttons and status show only when the repo is on GitHub.
7. Opening a PR or branch as a workspace, Run in the cloud, stacking PRs and updating to a PR's head are refused with a short reason.

## Requirements

1. `Settings.experimentalInPlace` (missing = off) gates everything; `Repo.workspaceMode` (missing = `worktree`) picks per project.
2. An in-place workspace has `inPlace: true` and `path === repo.path`.
3. In place: no `git worktree add`, no new branch, no fetch, no setup script on create or restore.
4. In place: no per-turn `git.snapshot`; revert never calls `git.restore`.
5. In place: archive, delete and archive cleanup never move or delete the folder and never delete or rename the branch.
6. In place: PR UI is hidden when the repo has no GitHub owner.
7. With the switch off, every decision matches today's worktree behavior; a test checks this.

## Design

- `src/shared/workspaceMode.ts` holds every decision that differs (setup, snapshot, revert, archive, branch rename/delete, PR UI, refusals), so the worktree answers are visible and tested in one place.
- `src/main/index.ts`: `createWorkspace` hands off to `createInPlaceWorkspace` when `newWorkspaceInPlace(settings, repo)`; `runScript` skips setup; archive/restore treat in-place like the orchestrator; `nameWorkspace` doesn't rename the branch; `repo:workspaceMode` IPC saves the setting; stack and PR-follow handlers refuse.
- `src/main/agent.ts`: snapshot and restore gated. `src/main/archive.ts`: `deleteBranchIfDone` refuses in place. `src/main/cloud.ts`: run in cloud and teleport refuse in place.
- Renderer: the switch in `Modals.tsx`, the per-project select in `ProjectsSettings.tsx`, PR UI gated in `RightPanel.tsx`, `WorkspacePreview.tsx` and `prState.ts`, Run in the cloud hidden in `Center.tsx`.
- Decision record: [0031](../decisions/0031-in-place-workspaces-behind-a-switch.md).

## Compliance, privacy and security

- No change to Claude access, sign-in or what leaves the machine.
- Agents in place edit the person's real checkout. Permission mode is unchanged; the setting text says what is skipped.

## Testing

- `test/in-place.test.ts`: flags off gives worktree answers for every decision; in place, revert doesn't restore files and archive doesn't delete the branch, against a real git repo.
- Manual: `npm run dev`, turn the switch on, set a small test repo to in place, make a workspace, chat, revert, archive and restore.

## Rollout

Off by default. No migration: missing fields mean off and worktree. Not merged until tried locally with `npm run dev`.

## Open questions

- Should two in-place workspaces in one repo be allowed before the checkout lock exists? Allowed for now.
- Should Changes compare with the default branch instead of the commit the workspace started on?

## Future work

Each behind its own off-by-default switch: claude.ai/code web pane, a Sessions page for sessions running elsewhere, a checkout lock and file claims, other agent apps over SSH, workspaces on remote hosts.
