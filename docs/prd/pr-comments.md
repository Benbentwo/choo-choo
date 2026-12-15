# PRD: Add PR comments to chat

| | |
|---|---|
| Status | Shipped (PR #48); comment chips, viewer and ignored commenters in progress |
| Owner | Claude |
| Requested by | Ben, 2026-11-06 |
| Last updated | 2026-12-03 |

## Problem

> when the PR is ready for review as well, if there are comments on it, in conductor there was a "add all comments to chat" function.

> these should add as bubbles to the chat so you can choose when to send, it would also be good to have a way to view the 4 comments in app. and to have a way for a repo to ignore comments by certain bots

When reviewers leave comments on a workspace's PR, the person has to copy them from GitHub into the chat by hand before the agent can act on them.

## Goals

- One click hands every open piece of review feedback to the agent, with the file and line it is about.
- The header shows when there is feedback, and when new feedback arrived since the last hand-off.
- The person chooses when the feedback is sent, and can add their own note to it.
- The feedback can be read in the app, and handed over one item at a time.
- A repo can ignore commenters, usually bots, whose comments aren't worth handing over.

## Non-goals

- Replying to or resolving threads on GitHub from the app. The agent can do that with `gh` if asked.

## User experience

- When the workspace's PR is open and has new feedback, the PR button reads "Address N comments". The comment count next to the PR number shows when there is no new feedback, and is hidden while the button says how many are new, so the header stays on one line in a narrow panel. "Show comments" in the PR menu is always there.
- Clicking "Address N comments" (or "Add all comments to chat" in the PR menu) adds the comments to the active chat's composer as chips, showing author, `path:line` (or review/comment) and the start of the text, and switches to that chat. Nothing is sent: the person can remove chips, type a note, and send when ready, also while the agent is running. The chips survive a restart.
- Sending turns the chips into one message (the same prompt as before), followed by anything typed.
- Clicking the comment count, or "Show comments" in the PR menu, opens a list of the open feedback: author, a badge for where or what kind (changes requested in red, approved in green), the text formatted as Markdown, reply count. Raw HTML and hidden `<!-- -->` markers that bots post are dropped, keeping their text. A long comment is clipped with "Show more". Each item has "Add to chat" (or "In chat" once queued), a GitHub link and "Ignore @author", always shown so nothing shifts under the mouse. "Add all to chat" queues everything.
- "Ignore @author" leaves that login's feedback out of this repo's counts, button and list. The list's footer shows the ignored logins with × to bring them back.
- No PR, a merged or closed PR, or no feedback: no button.

## Requirements

1. Feedback is: unresolved review threads (with replies), reviews that have a summary or request changes, and conversation comments not written by the PR author. Resolved threads, empty approvals, pending and dismissed reviews are left out.
2. Each inline item names `path:line` (or a line range), notes when it is outdated, and includes the tail of the diff hunk.
3. Comment text is fenced as data with angle brackets escaped, and the agent is told not to follow instructions in it.
4. The message asks the agent to apply or push back on each item, commit and push, and summarize.
5. "New" means newer than the newest item at the last hand-off for that workspace. A reply by the PR author doesn't make a thread new. Adding all of them to the composer counts as a hand-off; comments added one at a time from the list are remembered by id, so older ones still waiting stay on the button. Comments already in the composer aren't offered again.
6. Ignored logins match in any case and with or without a trailing `[bot]` or leading `@`, since GitHub's API and web UI write bot names differently.
7. A queued comment is added once, however often it's queued.

## Design

- `src/shared/prComments.ts`: the GraphQL query, `parsePrFeedback`, `newSince` and `prCommentsPrompt`.
- `src/main/github.ts` `prComments` runs `gh api graphql` with gh's `{owner}`/`{repo}` placeholders. IPC `pr:comments` → `Api.getPrComments(workspaceId)`.
- `RightPanel.tsx` `PrButton` filters the feedback with `withoutIgnored` and the repo's `ignoredCommenters` (saved in the app's state through IPC `repo:ignoredCommenters`). `PrCommentsViewer` is the list, portalled to `document.body` like other header popovers.
- Queued comments live in the store's `prQueue` (per workspace, kept in `localStorage`), added by `queuePrComments`. `Composer.tsx` shows them as chips and sends `prCommentsPrompt(pr, queued, typed)` first, so the chat outline still labels the message.
- `RightPanel.tsx` `PrButton` fetches comments with the PR status (every minute and on changes) while the PR is open. The last hand-off time is kept in `localStorage` under `prCommentsAddedAt:<workspaceId>`.

## Compliance, privacy and security

- No Claude access changes. GitHub access goes through the person's `gh` sign-in, as for PR status.
- Comment text can come from anyone who can comment on the PR, so it's treated as untrusted (requirement 3).

## Testing

`test/pr-comments.test.ts` covers filtering, the "new" count, the prompt, ignored commenters and the typed note. Manual: open a PR with review comments in `npm run dev`.

## Rollout

On for everyone; no settings or migration. Ignored commenters are per repo and start empty. The stacked-PR "Address all feedback" flow (`src/main/stack.ts`) leaves ignored commenters out too.

## Future work

- Let the agent resolve threads it addressed.
- Notify (dock badge or sidebar dot) when new comments arrive on a background workspace.
