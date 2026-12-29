# PRD: Claude Duet dispatcher

| | |
|---|---|
| Status | Shipped (PR #221); auto mode and model picker added 2026-12-10 |
| Owner | Ben |
| Requested by | Ben, 2026-12-04 |
| Last updated | 2026-12-10 |

## Problem

Claude Duet is Anthropic's proactive assistant. It runs on its own cloud computer and reaches apps through Claude connectors, so it can't call anything that only exists on this computer. Ben wants Duet to hand work to Choo Choo: start a workspace, send a request to a project, follow up on a thread. Opening a port or tunnel for it is ruled out ([decision 0028](../decisions/0028-duet-through-remote-control.md)).

> could we have a duet integration where when you enable duet integration a session runs that knows about your projects threads etc in CC and can handle the delegation to projects or threads?

## Goals

- One switch turns it on. From then on a Claude Code session named "Choo Choo dispatcher" is always running with Remote Control, and it knows Choo Choo's projects, threads and workspaces.
- Duet (or claude.ai/code, or the Claude app) asks the dispatcher in words; the dispatcher routes the request: to a project chat, a thread, a workspace, or a new workspace.
- Nothing on this computer listens to the internet.

## Non-goals

- A Duet connector, API or webhook: none exists.
- The dispatcher doing the work itself. It has no shell, file edits or web tools.

## User experience

Settings › Integrations › **Claude Duet**:

- Switch on: Choo Choo starts `claude remote-control` in its own folder and shows its state (Starting, Needs you, Connected, Stopped), the session link, and a terminal. The first time, Claude Code may ask to trust the folder and to enable Remote Control; the terminal opens so you can answer.
- **Repos it may use**: All repos (default), or Only these: repos grouped by GitHub owner, where ticking an owner allows all its repos, including ones added later. A project shows up only when all its repos are allowed.
- **Start new workspaces in plan mode**: on by default.
- **Ask me first**: off by default. When on, every start or message waits for Allow in a Choo Choo dialog (10 minutes, then it counts as Deny). Reading never asks.
- **Start in auto mode**: on by default. The dispatcher runs in Claude Code's auto permission mode, so the Claude app's "Always allow messages" switch (on its "Message to Claude" prompt) works and the person stops approving each message Duet sends. That switch is greyed out unless the session is in auto mode. Off: `dontAsk`, as before.
- **Dispatcher model** and **Thinking**: Sonnet at Low by default, since it only routes requests (Ben, 2026-12-10). Haiku, Opus and Fable can be picked. Changing the mode, model or thinking restarts the dispatcher.
- **Restart**, and **Show terminal**.
- **Let other apps on this computer use these tools** (experimental, off): an MCP client such as Antigravity gets the same tools and rules, plus project memory, through a local bridge. The repo list, plan mode and Ask me first show when either switch is on. See [Gemini project chats and the local tool server](gemini-orchestrator.md).

In Duet: "Ask my Choo Choo dispatcher session to start a workspace in my-app that fixes the login redirect."

## Requirements

1. The dispatcher runs the person's own Claude Code binary with Remote Control; Choo Choo never talks to claude.ai itself.
2. It restarts when it exits: 6s, then doubling to 5 minutes; after 5 quick failures in a row it stops and says why.
3. Its tools: `overview`, `send_to_project`, `send_to_thread`, `start_workspace`, `message_workspace`, `read`. Everything is filtered by the repo allowlist.
4. Everything it sends starts with `[From Claude Duet]`, so threads and workspaces know where it came from.
5. At most 3 workspaces it started run at once.
6. Shell, file reads and edits, web tools and subagents are denied by rule, which holds in every mode. In auto mode (the default) Claude Code's classifier decides on any other tool, such as one from the person's own MCP servers; with auto mode off it is refused without a prompt (`--permission-mode dontAsk`).
7. The model and thinking level go in the `--settings` file (`model`, `effortLevel`) and in `ANTHROPIC_MODEL` / `CLAUDE_CODE_EFFORT_LEVEL` for the dispatcher process, which outrank a model or level saved in the person's own Claude Code settings. `effortLevel` doesn't take Max, so Max comes from the environment only.

## Design

- `src/shared/duet.ts`: settings, the dispatcher's instructions, its `.mcp.json` and settings file, the MCP JSON-RPC handling and tool checks.
- `src/main/duet.ts`: a local socket (`choo.sock` in a folder only this user can open; a named pipe on Windows) and the dispatcher process in a pty, restarted on exit. Each start makes a new random token.
- The dispatcher's `choo-choo` MCP server is a tiny bridge script run by Choo Choo's own Electron as Node (`ELECTRON_RUN_AS_NODE`). It sends the token, then passes MCP lines between Claude Code and the socket.
- `src/main/duetHost.ts`: what each tool does, through the same paths the person uses: `sendFromPerson` for project chats, threads and workspaces (it steers or queues a busy chat and reopens a resolved thread), `createWorkspace` + `sendToChat` for new workspaces.
- Files: `<userData>/duet-dispatcher/` holds `settings.json` (passed with `--settings`; a folder's own settings are ignored until it is trusted), `choo-bridge.cjs`, the socket, and `session/` (the working folder with `CLAUDE.md` and `.mcp.json`).
- IPC: `duet:status`, `duet:restart`. Setting: `Settings.duet`.

## Compliance, privacy and security

- Claude access: the unmodified `claude` binary with the person's own sign-in ([decision 0001](../decisions/0001-official-claude-access-only.md)). `ANTHROPIC_API_KEY` is cleared for it, since Remote Control needs the claude.ai sign-in.
- Network: Remote Control makes outbound HTTPS requests to Anthropic only and opens no inbound port. Choo Choo's socket is local and needs a token.
- Who can drive it: anyone who can use the person's Claude account (claude.ai/code, the Claude app, Duet). That is the same reach as Continue on phone. The allowlist, plan mode and Ask me first limit what that reaches.
- What leaves the machine: what the dispatcher reads with its tools (project, thread and workspace names, statuses and recent messages) goes to Anthropic as part of that Claude Code session, like any session.

## Testing

`test/duet.test.ts`: settings, tool checks (allowlist, approval, plan mode, labels), restart backoff, and the bridge passing MCP over a real socket. Checked by hand that Claude Code loads the `.mcp.json` with the `--settings` file, connects through the bridge and calls `overview`.

Ben's live test (2026-12-04): Duet found the dispatcher by name, called it and came back with his projects and their repos. No Anthropic page documents Duet driving Remote Control yet, so this may change.

Without a working terminal (a broken node-pty build, or the cloud container that records the README GIF), the dispatcher runs as a plain child process; Claude Code's first-run questions then have to be answered once in a terminal.

## Rollout

Off by default. `normalizeDuet` fills the setting for existing saves, so people who already use it move to auto mode on Sonnet at Low on their next start. If an organization turns auto mode off, Claude Code starts the session in its default mode instead; turn the switch off to get `dontAsk` back.

## Open questions

- With `--settings`, Remote Control sessions don't get auto-compact. A long-lived dispatcher may need a Restart now and then.

## Future work

- Owner updates back to Duet (it reads the dispatcher's replies only when it asks).
