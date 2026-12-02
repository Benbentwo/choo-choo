# PRD: Review tab: draft PR comments, and Claude Code's /code-review

| | |
|---|---|
| Status | In review (PR #184) |
| Owner | Claude |
| Requested by | Ben, 2026-12-02 |
| Last updated | 2026-12-02 |

## Problem

> the review experience is a little odd. I think we should clarify more the difference between "Review" and "/Claude code review". Furthermore the review that choo choo has a built in prompt for should prepare comments, ideally with suggested changes as much as applicable, and not post the review. this lets the human then review the prepared comments before posting. we should make it easy to modify or delete prepared comments.

The Review tab had "Start review" and "/code-review" side by side with no word on how they differ. Both produced a read-only list of findings. To get a finding onto the PR the person had to open the diff, add it to their GitHub review one at a time, and rewrite it as a comment.

## Goals

- The two kinds of review are named and described where you start them and above their results.
- Choo Choo's own review comes back as draft PR comments, written to the PR author, with a GitHub suggested change whenever a concrete one applies.
- Drafts are easy to edit and delete, and survive tab switches and restarts.
- Nothing reaches GitHub until the person presses Post and confirms.

## Non-goals

- Undo for a deleted draft.
- Approve or Request changes from this list. Drafts post as a Comment review; "Your GitHub review" above still does Approve and Request changes for comments written by hand.
- Changing Claude Code's /code-review itself. It stays a bug hunt whose findings are only listed.

## User experience

- **Starting a review.** With no review yet, the tab shows one card per kind, each with a one-line description and a button:
  - **Draft review comments** (Choo Choo): "Choo Choo drafts line comments with suggested changes. Edit or delete them, then post them to the PR yourself."
  - **Security review** (when the security reviewer is on): drafts comments for security problems the same way.
  - **Claude Code /code-review**: "Claude Code's built-in bug hunt. Findings only; nothing is drafted or posted."
- After a review the top row has the short buttons (Draft comments, Security review, /code-review) with the descriptions as tooltips.
- **Results.** Each review has a section headed by its kind's name, with its status (reviewing…, N drafts · M posted, N findings), its description and Open chat.
- **Draft comments.** Each shows severity, `file:line` or `file:start-end` (opens the diff at that line), the comment, and the suggested change as code. On hover: Edit, delete (×), and Ask the agent to fix this (not on someone else's PR). Edit opens the comment and the suggested change in text boxes; ⌘↵ saves and Esc cancels. Deleting is immediate.
- **Starting another review.** Draft comments and /code-review share one place in the tab, and the security review has its own. If the review being replaced still has unposted drafts, the tab first asks "N unposted drafts from the last review will be hidden. Start a new review?"
- **/code-review findings** stay a list of findings with Ask the agent to fix this, plus "Turn into draft comments", which copies them into drafts without suggestions.
- **Posting.** With an open PR, the footer has "Post N comments to PR #x". It says how many will land in the summary because their lines aren't in the PR's diff. Pressing it asks for confirmation, posts one review, and shows "Posted a review on PR #x with N line comments" (and how many went in the summary) with Open. Posted drafts stay in the list, dimmed and tagged "posted", and can't be edited.
- **No PR.** The footer says there is no open PR and offers "Send all to agent", which sends every draft, with its suggested code, to the workspace's chat as one message.
- **In the diff.** Unposted drafts show on their line with the edited text and suggestion; deleted and posted ones don't. Findings from /code-review show as before, with Add to GitHub review and Fix.

## Requirements

1. The review prompts ask for `{file, startLine?, line, severity, message, suggestion?}`, with lines in the new file, `message` written as the comment to the PR author, and `suggestion` as the exact replacement for lines `startLine`..`line` when a concrete change applies.
2. The prompts tell the agent not to post anything to GitHub and not to change files.
3. Parsing still accepts `fix` and older replies; it also takes `body` for `message` and `start_line`. A `startLine` not before `line` is dropped, and an empty suggestion counts as none.
4. Drafts are made once per review chat, as soon as the review finishes; deleting them all does not bring them back. They're stored per review chat in `localStorage`.
5. Posting makes exactly one `POST /repos/{owner}/{repo}/pulls/{n}/reviews` with `event: COMMENT`, pinned to the PR's head commit. Line comments use `line`, `side: RIGHT`, and `start_line`/`start_side` for a range. Suggestions are ```` ```suggestion ```` blocks, with a longer fence when the code holds backticks.
6. A comment goes in the review body instead of inline when any of its lines isn't in the PR's diff, the file has uncommitted changes, or the worktree isn't on the PR's head commit. Suggestions there are plain code blocks, since GitHub can't apply them outside a line comment.
7. Nothing is posted without a confirmation, through the person's own `gh` sign-in.

## Design

- `src/shared/types.ts`: `ReviewFinding.startLine` and `.suggestion`; `Chat.reviewKind` adds `'claude'` for /code-review chats (older ones are recognized by their title).
- `src/shared/prReview.ts`: `PreparedComment`, `suggestionBlock`, `preparedText`, `findingWhere`, `preparedProblem`, `preparedReviewPayload` (splits inline from body comments).
- `src/renderer/src/review.ts`: prompts, `REVIEW_KINDS` (names and descriptions), `kindOf`, parsing, `seedPrepared`, `useReview` (drafts once there are any, else raw findings), `fixMessage` and `draftsMessage`.
- `src/renderer/src/store.ts`: `preparedComments` keyed by review chat id, saved by `setPrepared` to `localStorage['preparedComments']`.
- `src/renderer/src/components/AgentReview.tsx`: the Review tab section. `DiffView.tsx` and `ChatView.tsx` show suggestions.
- Main: IPC `pr:postPrepared` → `Api.postPreparedComments(workspaceId, comments)`. It loads the PR's diff lines, HEAD and dirty files (shared with `pr:diffTarget`), builds the payload and posts it with `gh api --input -` (`github.postReview`). It returns the review URL and which ids went inline and which into the body.

## Compliance, privacy and security

- No Claude access changes: reviews run in ordinary chats through the Agent SDK.
- GitHub goes through the person's `gh` sign-in ([decision 0003](../decisions/0003-oauth-for-integrations.md) is unchanged: no new sign-in). The review posts as them, only after they confirm.
- Draft text stays on the machine in `localStorage` until posted.

## Testing

`test/review.test.ts` covers parsing of suggestions, ranges and the old `fix` field, the prompts, `kindOf`, the message to the agent and the question before a new review hides unposted drafts. `test/prepared-review.test.ts` covers the payload: suggestions and ranges inline, and lines outside the diff, uncommitted files and a worktree behind the PR going into the body. Manual: run a review in `npm run dev`, edit and delete drafts, restart, and post to a PR with a stand-in `gh`.

## Rollout

On for everyone. Reviews from before this change become drafts (without suggestions) the first time their workspace's Review tab or diff opens.

## Future work

- Undo for a deleted draft.
- Post drafts together with "Your GitHub review" as one Approve or Request changes review.
- Bring back the hidden drafts of an earlier review (they stay in `localStorage`).
- Re-draft from a follow-up turn in the same review chat (today drafts come from the first finished review).
