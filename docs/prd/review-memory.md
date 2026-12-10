# PRD: Reviews in a project: project memory and review lessons

| | |
|---|---|
| Status | In review |
| Owner | Claude |
| Requested by | Ben, 2026-12-02 |
| Last updated | 2026-12-09 |

## Problem

> we might also want a PR review to be opened in a project so that we could have memory affect how the PR is reviewed

Projects keep a memory file (conventions, decisions, who owns what), but the AI review ([review.md](review.md)) ran in a workspace that knew nothing about it. It flagged things the team had already decided were fine, missed the checks the team cares about, and made the same unwanted comments review after review. When the person reworded or deleted an AI draft, that correction was lost.

## Goals

- A PR's review can be opened in a project, and its AI review then follows that project's memory.
- What the person changes in the AI's drafts before submitting comes back to that memory as short review lessons, so the next review does better.
- It's always clear which memory a review follows, and easy to switch.

## Non-goals

- A memory editor. Lessons are plain bullets in the memory file; the orchestrator, threads and the person edit it as before.
- Changing Claude Code's /code-review. It runs as Claude Code ships it, without the memory.
- Learning from hand-written comments, or from reviews posted on github.com.

## User experience

![Opening a review in a project, drafting with its memory and saving lessons](../media/gifs/review-memory.gif)

- **Opening a review in a project.** On the PRs page, the ⌄ button next to Open (or right-clicking a PR) lists projects: "Open the review in a project", projects with the PR's repo first, others marked "adds the repo". Picking one opens the PR's workspace in that project (or moves it there if it's already open): it shows under the project in the sidebar, under *No thread*, with the project in its breadcrumb. A workspace a project thread started is already in its project.
- **A repo's default project.** On the PRs page, each repo header has a project picker ("Default project" on hover until one is set, then the project's name). With one set, opening any of that repo's PRs (Open, double-click, Enter, a PR link or a notification) opens its new workspace in that project. Picking a project from a PR's ⌄ menu still wins, and a workspace that's already open, or already in a project, isn't moved. "No project" clears it.
- **Which memory.** The Review tab says which memory the AI review follows, above the review cards and in the AI review box: "Memory: Trip checkout project · 3 lessons" (hover for the file path), or "Memory: trailhead-web repo · empty" outside a project. Open in project (or Change) picks a project; "Take it out of the project" goes back to the repo's memory. The line shows when there's a project to pick or the repo has memory.
- **Drafting.** Draft review comments and Security review add the memory to their prompt, telling the reviewer to follow it: leave out comments it says the person doesn't want, match the tone it asks for, check what it says to check, and not edit the memory file.
- **Learning.** When the review is submitted, Choo Choo compares each AI draft with what went out. Edited drafts (beyond whitespace) and deleted ones are sent to Haiku with the lessons already known, which writes at most three short, general lessons, or none. They're added under `## Review lessons` in the memory file, dated, and a card under "Review posted to GitHub." lists them: "Saved 2 review lessons to the Trip checkout project's memory". If nothing general came out it says "Your edits didn't add a new review lesson."; a failure says why. Moving a draft to the agent, Discard and drafts you wrote yourself don't count. When you talked an AI draft over with the review agent (Discuss, in [Line comments](review-comments.md)), what you said goes to Haiku with that draft's change, so the lesson can carry your reason, not only the new wording.
- **Settings › Reviews › AI review comments.** "Use project memory in AI reviews" and "Learn from my edits to AI drafts", both on by default.

![The PRs page menu](../media/review-memory/prs-open-in-project.png)

## Requirements

1. A workspace is in a project when its `orchestratorId` is the project's id. `ws:setProject` sets it (clearing `threadId`, adding the repo to the project if missing) or clears it with `null`. Orchestrator workspaces can't move.
2. A review uses the project's memory (`memory/groups/<project>.md`) when its workspace is in a project, else the repo's (`memory/<repo>.md`).
3. With "Use project memory in AI reviews" on and the memory not empty, Draft review comments and Security review prompts include it in a `<project-memory>` block after the draft-only rule, cut at 20,000 characters.
4. AI drafts keep what the AI first wrote (`CodeComment.aiText`). Deleting an AI draft from Your GitHub review or the diff remembers it (`droppedDrafts`, kept in `localStorage` until submit or Discard).
5. An edited AI draft's change carries what the person said in its discussion (`DraftChange.said`), redacted like the draft text.
6. On a successful submit, with "Learn from my edits to AI drafts" on and at least one edited or deleted AI draft, the changes (secrets redacted) go to Haiku with no tools; the reply's `lessons` (at most 3) are added under `## Review lessons`, skipping ones already there, keeping the newest 30. The memory file is read again right before writing. The rest of the file is never changed.
7. Learning never blocks or undoes the submit.
8. `Settings.prsDefaultProject` maps a repo ("owner/repo", lowercase) to a project id. `openPrWorkspace` with no project given puts a newly opened PR workspace in that project, when projects are on and the project still exists; it never moves a workspace that was already open or is in a project.

## Design

- `src/shared/reviewLessons.ts`: `ReviewMemory`, `DraftChange`, `draftChanges` (edited and deleted AI drafts, and how many went out unchanged), `memoryForReview` (the prompt block), `lessonsPrompt`, `parseLessons`, `lessonsIn`, `withLessons`.
- `src/main/reviewMemory.ts`: `reviewScope`, `reviewMemory`, `learnFromReview` (uses `askHaiku` from `naming.ts` and the orchestrator's `readMemory`/`writeMemory`).
- IPC: `review:memory` (`reviewMemory`), `review:learn` (`learnFromReview`), `ws:setProject` (`setWorkspaceProject`).
- Renderer: `REVIEW_PROMPT` and `SECURITY_REVIEW_PROMPT` take the memory block; `AgentReview.tsx` fetches it when starting and shows `ReviewMemoryLine`; `ReviewDrafts.tsx` collects changes on submit and shows the lessons card; `removeCodeComment` in `store.ts` records deleted AI drafts; `openPrWorkspace(pr, groupId)` and the PRs page menu; `RepoDefaultProject` on the PRs page repo headers, with `defaultProjectFor` and `withDefaultProject` in `src/shared/prInbox.ts`.
- Settings: `ReviewSettings.useMemory` and `.learnFromEdits` (`src/shared/reviewUpdates.ts`), in `SETTINGS_INDEX`.
- Orchestrator threads already see memory changes (`memoryTurnPrefix`) and can't overwrite a newer file (`update_memory` refuses a stale save), so lessons written by a review reach them safely.

## Compliance, privacy and security

- Claude access is unchanged: the review runs in an ordinary chat through the Agent SDK, and lessons come from a one-shot Haiku call through the Agent SDK with the person's own sign-in, the same call that names workspaces ([decision 0001](../decisions/0001-official-claude-access-only.md)).
- Draft text sent for lessons is passed through `redactSecrets` first. Memory stays on the machine in `~/choo-choo/memory`.
- Nothing new goes to GitHub.

## Testing

`test/review-memory.test.ts`: adding lessons (new section, existing section mid-file, duplicates, the cap), parsing replies, `draftChanges`, `aiText` on drafts, the lessons prompt, which memory a workspace uses, reading it, the prompt block, and `learnFromReview` with a stand-in model (saves lessons, redacts secrets, leaves the file alone when nothing comes back). `test/pr-inbox.test.ts`: setting, reading and clearing a repo's default project, and ignoring a deleted project. Checked in the built app with the stand-in `claude` and `gh` (`scripts/demo`, scenes `review-memory`, `review-in-project-menu` and `pr-default-project`).

## Rollout

On for everyone. Workspaces outside a project use the repo's memory, which is empty unless a repo orchestrator saved something, so reviews there are unchanged.

## Future work

- Suggest a repo's default project when the repo belongs to exactly one project.
- Let a project thread own a review (`take_workspace` works today, by asking the thread).
- Undo for a saved lesson from the card.
