# 0031: In-place workspaces are an experimental, per-project opt-in

| | |
|---|---|
| Status | Proposed |
| Date | 2026-12-19 |
| Decided by | Ben |

## Context

Choo Choo gives every workspace its own git worktree and branch, and leans on that: each turn snapshots the tree, revert resets and cleans it, archive moves or removes the folder, and the branch is renamed after the first prompt and deleted when done. Some repos can't use worktrees (very large or LFS-heavy checkouts, tools that pin the checkout path). Running today's code against such a checkout would reset, clean or `git add -A` someone's real working tree. Most people don't need this.

## Decision

- Add in-place workspaces: the workspace's path is the repo's own checkout, on whatever branch it is on.
- They exist only while Settings › Projects › In-place workspaces (experimental) is on, and only for projects set to "In place". Both default off.
- In place, Choo Choo never runs a destructive git command on the checkout: no worktree add/move/remove, no branch create/rename/delete, no per-turn snapshot, no reset or clean on revert, no `git add -A` for cloud handoff. Archive only closes chats.
- Every behavior that differs goes through `src/shared/workspaceMode.ts`, with a test that the switch off gives today's answers.
- Later pieces of the same plan each get their own off-by-default switch.

## Consequences

- Repos that can't use worktrees can use Choo Choo, at the cost of revert being conversation-only and no isolation between agents in the same checkout.
- Features that need their own branch (stacks, PR checkout, cloud handoff) are refused in place, not adapted.
- A checkout lock is needed before parallel in-place agents are safe.

## Alternatives considered

- **Make worktrees cheaper (sparse checkout, shared LFS store)**: doesn't help tools that pin the checkout path, and still doubles large working trees.
- **On by default with a per-repo opt-in**: most people don't want it, and a wrong pick touches a real checkout.
- **Snapshot in place but skip `git clean`**: the snapshot still walks and stores the whole tree each turn, which is slow on big repos, and revert would still reset tracked files.
