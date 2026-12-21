# PRD: Automations

| | |
|---|---|
| Status | Shipped (PR #80), on whenever projects are (on by default); When/If/Then rules in review |
| Requested by | Ben, 2026-11-10; rules 2026-12-21 |
| Last updated | 2026-12-21 |

## Problem

Some work starts the same way every time: a new bug lands in the tracker, CI goes red on your PR, someone asks for your review. Today a person has to notice it, open the orchestrator and ask. Ben asked for checks that run by themselves against a connected tool and open a worktree per finding.

## Goals

- Write a check once (what to look at, what counts as a finding) and have it run on a schedule, on a GitHub event, or when you press Run now.
- Each finding gets its own workspace, like work the orchestrator starts by hand.
- Results land somewhere you already look: a project thread, or the repo.
- A finding never gets a second workspace, and one run can't open dozens of workspaces.
- Routing rules (Ben, 2026-12-21): "if a PR comes in from this repo, add it to this project, and assuming I have more than 50% of my remaining 5-hour budget, begin work and do a review on it." Organized as Events (When), Conditions (If) and Actions (Then).

## Non-goals

- Runs while Choo Choo is closed. That needs cloud runs; see Future work.
- Instant webhooks from GitHub, Linear or Notion. Choo Choo has no server ([decision 0004](../decisions/0004-no-server-git-for-sharing.md)).
- Slack and Notion events and actions, and actions that post to GitHub (phase 2 of the [plan](https://claude.ai/artifact/BjaaRw95sCPPxn3vXtnKod)).

## User experience

![Automations page](../media/automations/page.png)

- **Automations** sits in the top nav under PRs while projects are on (the default). The count is how many are on.
- The page lists each automation with an on/off switch, when it runs, where results go, and its last run. ▶ runs it now; Chat opens the conversation its runs post in.
- **New automation** opens an editor on the page that reads top to bottom: a name, **When**, **If**, where results go, **Then**, and the most workspaces per run (default 5). Each rule shows in the list as one line, such as "A new PR is opened in acme/web · Author is not me, 5-hour window left at least 50% → add to project, review it".

![Automation rules](../media/gifs/automation-rules.gif)

- **When**: every few hours, every day, weekdays, once a week (at a time), on a GitHub event, when my usage window resets (after [Continue work](continue-work.md) starts Up next), or only by hand.
- **GitHub events**: a PR asks for my review, a PR I'm reviewing changed for me (from [Review updates](review-updates.md): the PR's own code changed, someone answered your comment, or you were asked again; merges from main don't count; checked on the Settings › Reviews interval), CI fails on my PR, my PR gets a review (approved or changes requested), a new issue is opened, a new PR is opened. The last two take an optional label, and a list of repos to watch: `owner/repo` or `owner/*`, which don't have to be in Choo Choo. Empty means the target's own repos. Checked every two minutes while the app is open. Events about PRs in the inbox come from the target's repos, unless the rule has a *Repo is* condition.
- **If**: rows of field, operator and value, matched all (default) or any. Item fields: repo and author (several values, `*` wildcards; author also *is me*, *is not me*, *is a bot*), labels, title, and for PRs base branch, draft, lines changed and whether the review is asked of me directly. State: 5-hour window left and weekly window left (at least N%), time of day (`09:00-18:00`, local), weekday, agents running (at most N). With no conditions, always.
- **When only budget, time or agents don't match**: *Wait for them* (default) holds the item and checks again every two minutes for up to a day; *Skip it* drops it. Held items show under **Waiting** on the page with what holds them, and as "N waiting" on the rule's row.
- **Then**, in order, for each matching PR or issue:
  - **Add to project**: puts the item's repo in the target project (it must be in Choo Choo, or tick *Clone the repo if I don't have it yet*).
  - **Open a workspace and start work**: a workspace on the PR (one per PR; an open one is reused) or on a new branch for an issue, listed under the project. Its agent gets **Review it** (the Review tab's Draft review comments in a review chat, following project review memory; nothing is posted), **Fix failing CI**, **Address review comments**, or your own text with `{title}`, `{url}`, `{repo}`, `{number}`, `{author}`.
  - **Ask the project chat**: today's run, the prompt goes to the project thread or repo chat, which decides. Automations made before rules have only this.
  - **Start a project thread** with a message, and **Notify me**.
- **Test this rule** checks the rule as it stands against the newest 20 open items (or "right now" for other triggers) and lists Would run, Would wait or No match with the condition that stopped each. Nothing runs.
- **Run now** skips conditions; actions that need a PR are skipped.
- **Results go to**:
  - a project: runs post in a thread named after the automation (it shows in the Threads panel), and their workspaces list under the project;
  - a repo: runs post in a chat on that repo's orchestrator, and their workspaces list under the repo.
- **Recent runs** lists the last runs with why each ran (Scheduled, Run now, `owner/repo#12 CI checks failed`), the workspaces it opened, and how many findings it skipped.

![A run in its project thread](../media/automations/run-thread.png)

## Requirements

1. An automation has a name, a prompt, a trigger, a target (project or repo), a cap per run, and an on/off switch.
2. Schedules use local time. A run missed while the app was closed runs once when it opens, not once per missed slot.
3. A run that would start while the last one is still going is skipped and shows as skipped.
4. Each workspace a run opens is tied to a finding id. The app refuses a finding id the automation already handled, and refuses more than the cap in one run.
5. GitHub events fire only on change: turning on the first GitHub automation records where things stand and does not fire for PRs already open.
6. Runs can use whatever tools the orchestrator has: Linear and Notion from Settings › Integrations, Claude Code's own MCP servers, and add-on tools.
7. Deleting an automation keeps its chat, workspaces and run history.
8. Conditions run in the app without a model. Only actions start agents ([decision 0031](../decisions/0031-automation-rules-act-in-the-app.md)).
9. An item is acted on at most once per automation (the ledger), whatever its actions.
10. Item text (titles) reaches agents only as quoted data under the rule's own text.
11. No action approves, merges, or posts to GitHub, Slack or Notion.

## Design

- Data in `state.json` (`src/shared/types.ts` `AppState`): `automations`, `automationRuns` (last 300), `automationLedger` (finding ids per automation, last 1000), `githubWatch` (where the PR inbox stood at the last poll). Types and pure helpers in `src/shared/automations.ts`: `nextRun`, `diffInbox`, `runPrompt`, `describeTrigger`.
- `src/main/automations.ts` runs them: a 30 second tick for schedules, a two minute GitHub poll, and `runNow`. Events about the person's PRs reuse the PRs page query (`loadPrInbox`, `diffInbox`). New issues and PRs come from each target repo's newest 30 open issues (`gh.recentIssues`, `diffRepoItems`), remembering the highest number seen per repo in `githubWatch.latest`. A run is a turn in the automation's chat on an orchestrator, started with `runPrompt`.
- The chat: for a project, a thread on the project's orchestrator (`Chat.thread`, `Chat.automationId`); for a repo, a chat on the repo's orchestrator. The orchestrator is opened first so its own chat stays first.
- `orchestrator.queryOptions` takes `AutomationHooks` for turns in an automation's chat. `start_workspace` then requires `finding_id`, and `claim` (synchronous, so parallel calls can't both take the last slot) checks the ledger and the cap before the workspace is made. `start_workspace` is auto-allowed in these chats; the cap stands in for the person's OK.
- Workspaces a run opens get `automationId` and `threadId` (the run's chat), so automatic updates go back to that chat.
- Rules: `src/shared/automationRules.ts` holds conditions (`CONDITION_FIELDS`, `evaluate`, `needs`), actions (`ACTIONS`, `cleanActions`, `workspaceTask`), watched repos (`diffWatched`, kept per pattern in `githubWatch.watched`) and `describeRule`. `src/main/automations.ts` `dispatch` checks conditions per item (fetching only what they use: the `gh` login, `/usage`, a PR's details), holds blocked items in `automationHeld` (`recheckHeld` each poll), and `execute` runs the actions. Rules whose only action is Ask the project chat take the old path (`fire`).
- App side (`src/main/index.ts`): `automationWorkspace` opens the PR's workspace with `reuse` and sends the task; Review it opens a review chat with `REVIEW_PROMPT` (`src/shared/reviewPrompts.ts`, shared with the Review tab). `gh.watchedItems` reads a repo's issue list, or issue search for `owner/*` (`org:` then `user:`).
- IPC: `automation:save`, `automation:enable`, `automation:delete`, `automation:run`, `automation:test`. UI: `src/renderer/src/components/Automations.tsx`.

## Compliance, privacy and security

- Runs are ordinary orchestrator turns through the Agent SDK and the person's own Claude Code sign-in ([decision 0001](../decisions/0001-official-claude-access-only.md)).
- Integrations keep signing in with OAuth ([decision 0003](../decisions/0003-oauth-for-integrations.md)); automations add no tokens.
- GitHub is read through the signed-in `gh` CLI, as on the PRs page. Nothing new leaves the machine.
- A run's other tool calls still follow the chat's permission setting, so a run can stop and wait for an approval.

## Testing

`test/automationRules.test.ts`: conditions (wildcards, me, bots, budget holds, time ranges, any/all), cleaning, actions and templates, watched repos, and a routing rule end to end (held for budget, then routed and reviewed once). `test/automations.test.ts`: schedules, GitHub event diffing, the run prompt, the cap and ledger, skip while running, repo filtering, new issues by label, and `start_workspace` with a finding id. Screenshots above are from the built app with seeded state.

## Rollout

On whenever projects are (Settings › Projects › Project threads, on by default). With projects off, the page is hidden and nothing runs.

## Open questions

- Should a project thread get one thread per run instead of one per automation? One per automation keeps the Threads panel short; runs read as a history in it.

## Future work

- Phase 2 and 3 of the [plan](https://claude.ai/artifact/BjaaRw95sCPPxn3vXtnKod): Slack and Notion events and conditions through Claude Code's connectors, more GitHub events (ready for review, merged, assigned, mentions), outbound actions (GitHub comment or label, Slack post, Notion page) marked as sending outside, Choo Choo events (workspace finished, needs me, idle), and starter rules.

- Cloud runs and webhooks, so automations run with the app closed and fire instantly.
- A mark on sidebar rows opened by an automation.
