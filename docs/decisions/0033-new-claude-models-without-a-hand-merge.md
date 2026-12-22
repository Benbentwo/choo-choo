# 0033: New Claude models without a hand merge

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-21 |
| Decided by | Ben ("how can we support these automatically in the future?", then yes to both), Claude |

## Context

The model pickers send Claude Code an alias (`opus`, `sonnet`, …) and Claude Code decides which model that is, so Choo Choo has no model list to update. But a new model only works once the Claude Code that agents run knows it. That Claude Code ships inside the Agent SDK, and Dependabot's daily SDK PRs waited days to a week for a hand merge. When Opus 5.6 came out, the app was on SDK 0.3.352 (Claude Code 2.1.352), which didn't know it; 0.3.354 from the same day did.

## Decision

1. **SDK bumps merge themselves.** `.github/workflows/sdk-automerge.yml` runs hourly. It squash-merges an open Dependabot PR for `@anthropic-ai/claude-agent-sdk` when the PR changes only `package.json`/`package-lock.json`, its `check` job passed and no other check is failing or pending, pinned to the commit that passed. Then it starts CI and a published Beta build on main.
2. **Agents run the newer Claude Code.** Settings › General › Claude Code gets **Newest** (the new default): your installed `claude` when its version is newer than the bundled copy, else the bundled one. Bundled and installed can still be pinned. A saved `bundled` from before (the old default) moves to Newest once.

## Consequences

- A new model works the day it ships for anyone who keeps `claude` updated, and within hours of the SDK release for Beta users. Stable users still need a release.
- The schedule, not the PR's events, does the merge: events Dependabot starts get a read-only token, and a merge made with the job token starts no workflows. That is why the workflow starts CI and Beta itself with `workflow_dispatch`.
- An SDK bump is trusted on green CI alone. If one breaks something CI can't see, it reaches Beta without a person looking. Stable releases are still cut by hand.
- With Newest, your installed Claude Code can be newer than the SDK it talks to. That pairing is less tested than the bundled one; pin Bundled if it misbehaves.

## Alternatives considered

- **GitHub auto-merge on the Dependabot PR** (`gh pr merge --auto`): the merge would come from the job token, so Release Drafter and Beta would never run for it.
- **A list of model IDs in the app**: Claude Code already resolves aliases and reports the resolved model, and a list would need its own updates.
- **Always the installed `claude` when found**: an old installed copy would hold agents back from the bundled one.
