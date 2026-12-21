# 0031: Automations are When/If/Then rules that act in the app

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-21 |
| Decided by | Ben (asked for events, conditions and actions), Claude (how) |

## Context

Automations were one trigger plus one prompt, and every run was a turn in a project or repo chat that decided what to open ([0014](0014-automations-own-page-polled-events.md)). Ben wanted routing rules instead: if a PR comes in from this repo, add it to this project, and if more than half of my 5-hour window is left, start a review. He asked for the editor to read as Events (triggers), Conditions (if statements) and Actions (what to do), with Slack and Notion to follow.

A chat turn per event costs tokens even when the answer is "not this one", and filtering on author, repo or budget is something the app can do exactly.

## Decision

- An automation is a rule: one trigger (When), a list of conditions (If, all or any), and an ordered list of actions (Then). Old automations have no actions and behave as before, as a single "Ask the project chat".
- Conditions run in the app and cost nothing: item fields (repo, author, labels, title, base, draft, size, review asked directly) and state (5-hour and weekly window left, time of day, weekday, agents running). Budget reads the same `/usage` data as the sidebar; with no reading, budget passes.
- When only state conditions fail, the item waits (default, up to 24 hours, rechecked every two minutes) or is skipped, per rule.
- Actions that don't need judgment run in the app: add the PR's repo to the project, open a workspace on the PR and give its agent a task (Review it uses the Review tab's Draft review comments, so nothing is posted), start a project thread, notify. "Ask the project chat" stays for rules that need an agent to decide.
- A rule can watch repos by name (`owner/repo`, `owner/*`) that aren't in Choo Choo yet; the first look only records what is open.
- The per-run cap and the finding ledger keep applying: one workspace per item, ever.
- No action approves, merges or posts to GitHub, Slack or Notion yet. Outbound actions come later, opt-in per action and marked as such.

## Consequences

- Routing a PR costs no tokens until an action starts an agent, so rules can watch busy repos.
- Event text (PR titles) never reaches a prompt as instructions: actions quote the item under the rule's own text.
- Slack and Notion events need a model run to read (Claude Code's connectors), so they will cost a small Haiku check per poll; they are phase 2.
- The editor is longer; Test this rule shows what a rule would do before it is saved.

## Alternatives considered

- **Keep one chat turn per event and put conditions in the prompt**: costs a turn per event and an agent can misread "author is not me".
- **A server receiving GitHub webhooks**: ruled out by [0004](0004-no-server-git-for-sharing.md); polling while the app is open stays.
