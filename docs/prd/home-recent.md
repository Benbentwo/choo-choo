# PRD: Pick up where you left off, and Slack and Notion mentions on Home

| | |
|---|---|
| Status | In review |
| Owner | Ben |
| Requested by | Ben, 2026-12-03 |
| Last updated | 2026-12-04 (Open in project on mentions) |

## Problem

Home shows the app's name, three start buttons and Explore, so coming back to the app means hunting through the sidebar for whatever you were in. The request: "the home page of choo choo could be good to have a section on continuing work, which active threads/workspaces you've been working on recently, maybe integrate with slack or notion too?"

## Goals

- Opening Home shows the few things you were in most recently, and one click puts you back in each.
- Each row says enough to pick without opening it: the last message, whether it needs you, and where its PR stands.
- Optionally, the Slack threads and Notion pages that are waiting on you sit next to that, each a click from a new workspace.

## Non-goals

- A Slack or Notion sign-in in Choo Choo. The row uses the connectors Claude Code already has.
- An inbox: mentions are a short list to start work from, not something to triage, mark read or reply to.
- Replacing the sidebar, Up next or the PRs page.

## User experience

**Pick up where you left off** sits under the title on Home, above Continue work (Up next). It lists up to five of your most recent project threads and workspaces from the last 14 days, newest first, with Show more for up to ten.

- A row shows a branch icon (workspace) or the project mark (thread), the title, a status chip (Needs you, Working, New reply), the PR chip, the project or repo, and how long ago it was active. The second line is the start of the newest message, marked You or Claude.
- The PR chip says `#486 · Open`, `Draft`, `Approved`, `Changes requested`, `Merged` or `Closed`, colored to match; clicking it opens the PR on GitHub.
- A thread's row stands for the workspaces it started: they don't get rows of their own, their PRs show as number chips in the thread's row, and their activity moves the thread up.
- Clicking a row opens that workspace's latest chat, or the thread.
- Archived workspaces, resolved threads, review chats, orchestrator chats and hidden repos are left out. With nothing recent the section is hidden.

**Mentioned in Slack and Notion** is off until you turn it on with *Also show Slack and Notion mentions…* under the section, or in Settings › General. Then:

- Opening Home asks Claude Code, at most every 15 minutes, for the Slack threads that @-mention or DM you without a reply, and the Notion pages or tasks assigned to or mentioning you, from the last 3 days. Refresh asks again now.
- Each row shows a Slack (#) or Notion (N) mark, a one-line summary of what's asked, the channel or database, who, and when. Clicking the title opens the link.
- **Start workspace** opens the new-workspace composer on the repo you last started work in, with the link as its source, the same as pasting it in the source menu ([integrations](integrations.md)).
- **Open in project** (Ben, 2026-12-04: "I should be able to open a slack message into a project. Projects are the preferred way to work now a days"), shown when Projects are on and there is at least one: picks a project from a menu, starts a new thread there and opens it. The thread's first message is the mention's summary (so the thread takes it as its title), the channel and who, the link, and a request to read it with the Slack or Notion tools and suggest how the project should handle it, without starting work or replying until asked ([projects](projects.md)).
- With no Slack or Notion tools in Claude Code the row says so and points at Claude's connectors and Settings › MCP servers. A failed run shows its error and keeps the last list.

## Requirements

1. The recent list comes from local data only: chats, their newest message and the workspace's PR.
2. Threads and workspaces both appear; a listed thread folds in the workspaces it started.
3. The section is on by default and can be turned off (Settings › General › Pick up where you left off).
4. The mentions row is off by default; turning it on is the person's choice, on Home or in Settings.
5. The mentions run can only read: no built-in tools, and only Slack or Notion MCP tools whose names read (search, read, fetch, get, list…) and never write (send, post, create, update, react…).
6. Start workspace never sends anything on its own: it fills in the composer and the person presses Create. Open in project sends the thread's first message, since picking a project is the person's go-ahead; that message asks the agent to read and suggest only, never to reply in Slack or Notion or start work.

## Design

- `src/shared/homeRecent.ts`: `recentWork()` picks and orders the rows; `parseMentions()` cleans up the mention list (Slack links must be on slack.com, Notion links on notion.so or notion.site, https only).
- `src/main/archive.ts` `chatActivity()` (IPC `home:chatActivity`): each chat's newest message time, its plain-text start and who wrote it.
- `src/main/mentions.ts` (IPC `home:mentions`): one Agent SDK run on Haiku with `tools: []`, `settingSources: ['user']` so the person's connectors load, `canUseTool` allowing only `allowedMentionTool()`, at most 12 turns and 2 minutes. Cached in memory for 15 minutes; one run at a time.
- `src/renderer/src/components/RecentWork.tsx` draws both, on Home (`Home.tsx`). PR chips use `usePrState` (shared cache with the sidebar). Start workspace sets the store's `draftSource`, which `NewWorkspace` takes once. Open in project opens the project's orchestrator workspace, creates a chat there (a new thread) and sends `mentionThreadPrompt()` (`src/shared/homeRecent.ts`).
- Settings: `homeRecent` (on unless false), `homeMentions` (off unless true).

## Compliance, privacy and security

- Claude access goes through the official Agent SDK and the person's Claude Code ([decision 0001](../decisions/0001-official-claude-access-only.md)).
- Choo Choo never signs in to Slack or Notion for this and never sees their tokens; Claude Code's own connectors do the reading ([decision 0003](../decisions/0003-oauth-for-integrations.md) is about sign-ins Choo Choo makes, and this makes none).
- What leaves the machine: the mentions prompt, sent to Claude with the person's sign-in, and the Slack and Notion searches Claude Code makes with the person's connectors. The list stays in memory and is not saved.
- The run is read-only by construction (requirement 5), so a prompt injection in a Slack message can't post or edit.

## Testing

`test/homeRecent.test.ts` covers ordering, what's left out, thread folding, the cap, mention parsing, the tool filter and the Open in project prompt. The `home-recent` demo scene (`scripts/demo/record.cjs`) drives the real app: a project thread with two PRs, two workspaces, then the mentions row from the stand-in Claude's `oneShots` reply and Start workspace.

## Rollout

Pick up where you left off is on by default; mentions are opt-in. No migration.

## Open questions

- Is Haiku good enough at finding "waiting on me" across Slack and Notion, or should the run use Sonnet?
- Should mentions refresh on a timer while Home is open, or only on open and Refresh?
- Should Start workspace pick the repo from the mention (a channel or database mapped to a repo)?

## Future work

- Linear issues assigned to you in the same row, once the Linear integration lands.
- Dismiss a mention so it stays gone.
