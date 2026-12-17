# PRD: AI-drafted review comments in your GitHub review

| | |
|---|---|
| Status | Shipped (PRs #184, #189) |
| Owner | Claude |
| Requested by | Ben, 2026-12-02 |
| Last updated | 2026-12-16 |

## Problem

> the review experience is a little odd. I think we should clarify more the difference between "Review" and "/Claude code review". Furthermore the review that choo choo has a built in prompt for should prepare comments, ideally with suggested changes as much as applicable, and not post the review. this lets the human then review the prepared comments before posting. we should make it easy to modify or delete prepared comments.

> we're looking for github esque reviews with ease of switching between generating ai review comments and modifying them and then choosing to post the review

The Review tab had "Start review" and "/code-review" side by side with no word on how they differ. Both produced a read-only list of findings. To get a finding onto the PR the person had to open the diff, add it to their GitHub review one at a time, and rewrite it as a comment.

## Goals

- One review, as on GitHub: AI-drafted comments and the person's own sit in the same "Your GitHub review", are edited the same way, and go out in one submit with Comment, Approve or Request changes.
- Choo Choo's own review comes back as draft PR comments, written to the PR author, with a GitHub suggested change whenever a concrete one applies.
- Moving between generating, editing and posting is quick: run the AI again without losing your edits, edit in the Review tab or in the diff, submit when ready.
- The two kinds of review are named and described where you start them.
- Nothing reaches GitHub until the person presses Submit review.

## Non-goals

- Undo for a deleted draft.
- Changing Claude Code's /code-review itself. It stays a bug hunt whose findings are listed, each of which can join the review.
- Drafting comments on a branch with no open PR. Findings show with Fix instead.

## User experience

- **Starting.** With no review yet, the Review tab shows one card per kind, each with a one-line description and a button, plus a "Read the changed files yourself" shortcut to open the first changed file's diff right away (and "Read diff" while an AI review is drafting):
  - **Draft review comments**: "AI drafts line comments, with suggested changes, into your GitHub review. Edit or delete them, then submit the review yourself."
  - **Security review** (when the security reviewer is on): drafts comments for security problems into your review the same way.
  - **Claude Code /code-review**: "Claude Code's built-in bug hunt. Lists findings; add the ones you want to your review."
- **AI review box.** After a run, the top of the tab has "AI review" with Redraft comments, Security review and /code-review, and one line per review: "Drafting comments…", "Drafted 5 comments into your review." or "No issues found.", with Open chat.
- **Your GitHub review.** Below it, every draft: the AI's (tagged "AI draft" or "AI security", with severity, plus a `± suggestion` tag when it has a suggested change) and the person's own from the diff. Each shows `file:lines`. An unedited AI draft shows a one-line tl;dr; edited or unsaved drafts and the person's own show the live comment text so you always see what will post. Clicking a draft opens the diff at its line, where the whole comment sits on the code, and marks it as the current draft (highlighted here and in the diff). "Go through in diff" (or "Continue in diff") opens the first or current draft. On hover: Edit, To agent / To review, and delete (×). Edit opens the comment and the suggested change in two boxes (with "Reset to AI draft" when changed from the AI's original text); ⌘↵ saves and Esc cancels, and live edits stay in sync across panes and auto-save on Submit ("Save edits & submit review") so an old version is never posted by mistake. Submit waits while any draft is being updated via Discuss. Then the summary, Comment, Approve or Request changes (Approve and Request changes only on someone else's PR), Submit review to GitHub and Discard.
- **In the diff.** AI drafts sit on their lines like hand-written drafts ("AI draft", severity, "Pending in your GitHub review"), with the suggested change, Edit (the same two boxes), Move to agent and remove. Each draft in your GitHub review also shows "Draft 2 of 5" with Previous and Next, which open the next draft on its code, across files, so the person reads and edits each one in place. The last has Ready to submit, which switches the right panel to the Review tab.
- **Comment counts.** The Changes list (Tree and Flat) shows a comment count on each file, as a GitHub PR's file list does: drafts plus the PR's open line threads.
- **Running it again.** Redraft comments replaces the AI drafts from the last run that you haven't edited. Edited ones ("AI draft, edited") and your own comments stay.
- **Lines GitHub won't take.** A draft whose lines aren't in the PR's diff (or with no line) says "Goes in the review's summary", and Submit adds it under the summary with its `file:lines`, its suggestion as plain code. Drafts on code that changed, on files with uncommitted edits, or while the worktree is behind the PR still block Submit until fixed, as before.
- **A review started on github.com.** If the person has a pending review on github.com, Your GitHub review says Submit will include those comments, and Submit adds the app's drafts to that pending review and submits it.
- **/code-review findings, or no PR.** Findings that aren't drafts are listed under "Findings" with Add to review (and Add all N to review) when there's an open PR, and Fix on your own branch. In the diff they show with Add to my review and Fix as before.

## Requirements

1. The review prompts ask for `{file, startLine?, line, severity, tldr, message, suggestion?}`, with `tldr` the gist in under 12 words, with lines in the new file, `message` written as the comment to the PR author, and `suggestion` as the exact replacement for lines `startLine`..`line` when a concrete change applies.
2. The prompts tell the agent not to post anything to GitHub and not to change files.
3. Parsing still accepts `fix` and older replies; it also takes `body` for `message` and `start_line`. A `startLine` not before `line` is dropped, and an empty suggestion counts as none.
4. A finished Draft review comments or Security review becomes drafts once per review chat, when the workspace has an open PR and its diff lines are known. Deleting them all does not bring them back. Review chats from before this feature stay findings.
5. The tl;dr is only shown, never posted, and is not used for review lessons. Editing a draft's text clears it. /code-review findings take theirs from ReportFindings' `short_summary`.
6. A draft keeps its suggestion inside its text as a ```` ```suggestion ```` block (a longer fence when the code holds backticks), which is what GitHub stores, so posting, moving and the agent message need nothing extra.
7. Submit makes one `POST /repos/{owner}/{repo}/pulls/{n}/reviews` pinned to the PR's head commit, or, with a pending review, `addPullRequestReviewThread` per draft and `POST .../reviews/{id}/events`. Every line of a range must be in the PR's diff to go inline.
8. Nothing is posted until the person presses Submit, through their own `gh` sign-in.

## Design

- `src/shared/types.ts`: `ReviewFinding.startLine` and `.suggestion`; `Chat.reviewKind` adds `'claude'` for /code-review chats (older ones are recognized by their title).
- `src/shared/prReview.ts`: `suggestionBlock`, `preparedText`, `splitSuggestion`, `findingWhere`, `goesInSummary`, `summaryWith`, `pendingThreadInputs`; `draftProblem` checks every line of a range.
- `src/renderer/src/review.ts`: prompts, `REVIEW_KINDS`, `kindOf`, parsing, `findingDraft`, `withReviewDrafts` (adds a run's drafts, replacing unedited ones from the last run of the same kind), `useDraftReviewComments` (drafts each finished review once; `draftedReviews` in the store and `localStorage`), `useReview` (findings that didn't become drafts).
- `src/renderer/src/store.ts`: `CodeComment` adds `reviewChat`, `reviewSource`, `severity`, `edited` and `tldr`; `currentDraft` per workspace, `goToDraft`, `editCodeComment`, `gist`, `commentCounts`.
- Components: `AgentReview.tsx` (`AgentReview` box and `AgentFindings`), `ReviewDrafts.tsx` (Your GitHub review, editable drafts, summary fallback, pending github.com review), `DraftComment.tsx` (`DraftText`, `DraftEditor`), `DiffView.tsx` and `ChatView.tsx` show suggestions.
- Main: `github.submitReview` looks for the person's pending review (`pendingReview`) and finishes it when there is one.

## Compliance, privacy and security

- No Claude access changes: reviews run in ordinary chats through the Agent SDK.
- GitHub goes through the person's `gh` sign-in ([decision 0003](../decisions/0003-oauth-for-integrations.md) is unchanged: no new sign-in). The review posts as them, only when they press Submit.
- Draft text stays on the machine in `localStorage` until submitted.

## Testing

`test/review.test.ts` covers parsing of suggestions, ranges and the old `fix` field, the prompts, `kindOf`, `findingDraft` and `withReviewDrafts` (replacing unedited drafts, keeping edited and hand-written ones, once per chat). `test/prepared-review.test.ts` covers the payload with suggestions and ranges, which drafts go in the summary and which block, the summary text, `pendingThreadInputs` and splitting a suggestion back out. Checked in the built app against a stand-in `gh` and `claude` (`scripts/demo`, scene `ai-review`).

## Rollout

On for everyone. Reviews run before this change keep showing as findings, each with Add to review.

## Future work

- Project memory and lessons from your edits: done in [review-memory.md](review-memory.md).

- Undo for a deleted draft.
- Re-draft from a follow-up turn in the same review chat (today drafts come from the first finished reply).
- Pull the pending github.com review's comments into the app's list, so they can be edited there too.
