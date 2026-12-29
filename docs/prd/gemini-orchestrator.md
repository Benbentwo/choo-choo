# PRD: Gemini project chats, a local tool server, and one writer per checkout

| | |
|---|---|
| Status | In review (experimental, off by default) |
| Owner | Ben |
| Requested by | Ben, 2026-12-29 ("I'm looking to have Gemini be the brain") |
| Last updated | 2026-12-29 |

## Problem

A project's chat and threads (the orchestrator) only run on Claude: its tools (start, steer and read workspaces, threads, memory, PR status) are built with the Agent SDK's in-process MCP server, which only Claude Code can see. Someone who wants Gemini to plan and route a project, with Claude and Codex workspaces doing the work, can't. Other agent apps on the same computer (Antigravity, Gemini CLI, Cursor) can't reach those tools either.

Projects whose repos can't use worktrees (very large or LFS-heavy checkouts) need [in-place workspaces](in-place-workspaces.md), where every workspace of a repo shares one folder. Two agents editing or building there at once trip over each other, and nothing said who commits.

## Goals

- A project's chat and threads can run on Gemini, with the same tools and permission prompts as on Claude.
- Other apps on this computer can use Choo Choo's dispatcher tools and project memory.
- Nothing listens on a network port unless the person turns on HTTP, and then only on 127.0.0.1.
- In a checkout that workspaces share, only one agent edits at a time, and the orchestrator says who commits and what each workspace may touch.

## Non-goals

- Codex as orchestrator (its CLI takes MCP servers differently; later).
- Listening on the local network (other computers, a phone). It needs TLS or paired keys first; see Open questions.
- A peer or phone API (WebSocket) to view and continue sessions on another machine.
- Locking checkouts against the person typing in a workspace, or against tools outside Choo Choo.
- Claims on single files.

## User experience

**Gemini project chats.** Settings › Projects › *Gemini project chats and threads (experimental)*. With it on, Models in projects (Settings › General and each project's Edit project) offers Gemini and Neon for the project chat and threads, and a chat's own model menu can switch to them. A project chat on Gemini behaves like one on Claude: it routes to threads; threads start workspaces on any model, read their reports, and save memory. Tool calls that need an OK show the usual permission card. Usage graphs and the context ring stay Claude only.

**Project folders.** New project and Edit project list *Folders* first: folders the project works in, git or not, such as a game folder, a folder of shared plugin repos or a `.claude` folder elsewhere. Git repos inside a folder (the folder itself, or up to three levels down) show under it with a tick, on for a newly added folder; ticked ones join the project as repos, so they get their own workspaces. Agents are told which repos sit in each folder, and `add_repo_to_project` takes the full path of one added later. The project chat and threads read the folders. `start_workspace` takes `folders` (by name) for a workspace that should edit one as well as its repo; it gets them as extra directories (Claude `additionalDirectories`, Gemini `--include-directories`, Codex `--add-dir`). One agent edits a folder at a time: a second writer is refused like in a shared checkout. Folders that no longer exist are skipped. A folder and anything inside it count as one place for the lock, so a worker on a shared folder and one on a plugin repo inside it don't both edit. A project still needs at least one git repo (picked, or found in a folder); running a workspace straight in a folder with no git is later.

**CLAUDE.md for Gemini and Codex workspaces.** Gemini CLI reads GEMINI.md and Codex CLI reads AGENTS.md, not CLAUDE.md. A Gemini or Codex workspace's first turn carries the repo's `CLAUDE.md` and `.claude/CLAUDE.md` (24 KB at most). Skills, hooks and MCP servers under `.claude` stay Claude-only.

**Repo status.** `repo_status` answers "is everything up to date?" for every repo and project folder, and for the git repos inside folders: branch, last commit, ahead/behind its upstream after a fetch with the person's own git sign-in (any host, Azure DevOps included), uncommitted changes and submodules. Folders that aren't git repos say so. It fetches remote-tracking refs only (`--no-write-fetch-head`, no prompts) and never changes files, branches or the index. Every orchestrator gets it, on any model.

**Project chat permissions.** Settings › Projects › Project chat permissions (shown with the Gemini switch) sets what Google project chats and threads may run on Antigravity CLI:

- Read-only (default): single read-only git and gh commands, as above.
- Auto: `agentMode: "auto"`, so Antigravity's auto mode decides which commands run (Google: "safe actions run automatically; risky ones pause to ask", and headless refuses what would ask). Explicit rules still win over the mode (Deny > Ask > Allow), so `write_file(*)` stays denied, but a script can still change files, and the one-writer lock covers workspaces only. The setting's text says so, and the chat is told to leave changes to workspaces. Auto mode isn't offered on work accounts or where the terminal sandbox is unsupported; there `agy` reports its own error. On Gemini CLI (API key) the shell already runs any command in yolo mode with the edit tools denied; aligning it with Read-only is a follow-up.

**Steering Google chats.** A message sent while a Gemini or Antigravity chat works (Settings › While Claude works: Steer) stops the running step, waits for the CLI process to exit, and resumes the same conversation (`--conversation` / `--resume`) with the message, with a note in the chat that the step was cut short. If the CLI hadn't started a session yet, the first message goes again with it. Queue mode, and Codex chats, still send after the turn. `agy acp` steers natively ("sending a prompt while a turn runs steers that turn"), but moving to it means a second protocol whose per-session settings (the write block, `--no-server`) aren't documented, so stop-and-resume comes first.

**Which CLI runs Google models.** With a personal Google account (Google One, AI Pro, Ultra), Google replaced Gemini CLI with Antigravity CLI (`agy`). Choo Choo runs Google models on `agy` when it is installed and no Gemini API key is set in Settings, and on Gemini CLI otherwise (API key or business account). Both use the person's own sign-in (`agy login`, or `gemini`); Choo Choo starts the unmodified CLI in headless mode, which Antigravity's terms allow, and never touches its tokens. With neither installed, the chat says how to install one. Sessions are kept as `agy:<conversation id>` so a Gemini CLI session is never resumed in `agy` or the other way round.

- Workspaces: `agy -p … --output-format stream-json --mode accept-edits --dangerously-skip-permissions` (plan mode: `--mode plan`; edits-only permission: no skip), `--add-dir` for extra folders, `--conversation` to resume.
- Project chats and threads: the same Choo Choo-owned folder as Gemini CLI, with `.agents/mcp_config.json` for the tools (never in the repo), and `--settings` (per session, never saved) with `agentMode: ""` (Antigravity's default mode, which asks before edits and commands; left out it would fall back to `auto`), `toolPermission: "request-review"`, the folder in `trustedWorkspaces`, `mcp(choo/*)` and single read-only commands allowed (`git status|log|diff|show|rev-parse|rev-list|ls-remote|submodule status`, also as `git -C <path> …` through `regex:` rules, `cd`, and `gh pr|issue view|list|diff|checks`), and `write_file(*)` denied. No skip flag, so headless `agy` soft-denies any other command or action. `--no-server` gives each turn its own embedded server, so a shared `agy` server already running can't bring other settings. Shell scripts stay refused, since a rule can't tell a read-only script from its text; the chat is told which commands run, and a refused command shows as one short line.
- Models: Antigravity's names carry the effort (`agy models` lists `gemini-4-neon-low` to `-xhigh`), so Neon at Medium runs `--model gemini-4-neon-medium` (Max uses xhigh) and no `--effort` is passed. The plain Gemini entry passes no `--model`, so `agy` uses its own default.
- `test/agy-1.6.4.ts` holds the flags, values, models and settings that agy 1.6.4 accepts (from its `--help`, `agy models` and Google's CLI reference), and the tests fail on anything else.

**Other apps.** Settings › Integrations › Claude Duet › *Let other apps on this computer use these tools (experimental)*. It shows a JSON block to paste into the app's MCP config (Antigravity: `mcp_config.json`), with Copy and Reset access. The app gets the dispatcher's tools (overview, send to project or thread, start or message a workspace, read) plus `read_memory` and `update_memory`, limited by the same repo list, plan-first and Ask me first settings as the dispatcher. Choo Choo must be open. Turning the switch off or pressing Reset access disconnects apps that are connected now.

*This computer's name* (default: the computer's host name) is shown to apps that connect. *Also answer over HTTP on this computer* (off) adds a second JSON block with `serverUrl` `http://127.0.0.1:<port>/mcp` (port 47790 by default, editable) and the access token in an `Authorization` header, for apps that only connect to a URL. If the port is taken, the row says so.

**One writer per checkout.** When workspaces share their repo's checkout, `start_workspace` and `message_workspace` refuse a second writer while one runs, and say which workspace is busy. `plan_first` agents only read and run alongside. `list_workspaces` shows `checkout: shared`, each workspace's model and its scope. `start_workspace` takes `scope` (what it may touch; the agent is told to stay inside it) and `commit` (`worker`: commit and push when done; `leave`: leave changes uncommitted for review).

## Requirements

1. Off by default; with the Gemini switch off, orchestrator chats move to Opus as before.
2. Gemini orchestrator turns get every orchestrator and add-on tool, with arguments checked against the same schemas.
3. Permission rules match Claude's: read-only tools never ask, `clone_repo` always asks until Always allow, automation and resolve tools are pre-approved.
4. Gemini CLI's write tools (`write_file`, `replace`, `save_memory`) are unavailable in orchestrator turns.
5. Gemini runs in a folder Choo Choo owns per chat, never the repo, with the project's repos readable.
6. The orchestrator's instructions go with the first turn of a session and again only when they change; memory goes with a turn only when the session lacks that version (decision 0022).
7. Tokens: one per orchestrator turn, gone when the turn ends; one for other apps, kept in a 0600 file next to the socket, replaced by Reset access.
8. HTTP (opt-in) binds 127.0.0.1 only. A request needs `Authorization: Bearer <token>`; one with an `Origin` header, or a `Host` other than 127.0.0.1, localhost or [::1], gets 403. POST `/mcp` only (JSON, batches, notifications get 202); 1 MB body limit. Reset access stops the old token at once.
9. A second writer in a shared checkout is refused through orchestrator tools; worktree workspaces are never affected.

## Design

- **Local tool server** (`src/main/localMcp.ts`, `src/shared/localMcp.ts`): one Unix socket (named pipe on Windows) in `<userData>/local-mcp/`, mode 0600. The first line of a connection is a token; it picks a toolset. MCP clients start `choo-bridge.cjs` (run on Choo Choo's own Electron as Node), which connects and pipes stdio both ways. The token comes from `CHOO_MCP_TOKEN` or, for other apps, from `CHOO_MCP_TOKEN_FILE`, so their config never holds it.
- **Capturing the tools** (`src/shared/geminiOrchestrator.ts`): `queryOptions` runs with `createSdkMcpServer` swapped for one that returns its tools. Each tool's zod shape becomes JSON Schema; calls are validated, then passed through `ask` (the same rules as the Claude path's `canUseTool`, via `toolOk` and `askPerson` in `agent.ts`).
- **Gemini turn** (`geminiOrchestratorTurn` in `src/main/agent.ts`): registers a toolset per server, writes `<userData>/local-mcp/gemini/<chat>/.gemini/settings.json` (our `mcpServers`, `trust: true`) and a `--policy` TOML denying the write tools, runs Gemini CLI there with `GEMINI_CLI_TRUST_WORKSPACE=true` and the repos as `--include-directories`. Gemini CLI only reads a system settings file root owns, which is why the folder's workspace settings carry the servers. `Chat.orchestratorPromptHash` tracks the instructions the session has.
- **Models**: `orchestratorModel` replaces the three "not Claude → Opus" spots in `index.ts` and `pickFor`.
- **Other apps** (`src/main/outsideApps.ts`): the dispatcher's `callTool` (shared/duet.ts, now with a caller name for prompts and the `[From another app]` prefix) plus memory tools with a version check.
- **Checkout lock** (`src/shared/checkoutLock.ts`): `writerIn(path)` finds a running chat not in plan mode in another live workspace with the same folder. Used before `start_workspace` (with the repo's path, which only in-place workspaces share) and `message_workspace`. `workerTask` adds the scope and commit rule to the task.
- IPC: `outsideApps:config`, `outsideApps:reset`.

## Compliance, privacy and security

- Claude access is unchanged: Claude chats still run on the Agent SDK and Claude Code. Gemini runs through the person's own Gemini CLI and sign-in.
- Nothing leaves the machine that didn't before; the socket is local and token-checked, and no port opens unless the HTTP switch is on, and then only on 127.0.0.1 ([decision 0036](../decisions/0036-local-tool-server.md)).
- Another app with the token can start agents in allowed repos. That's why it's off by default, shares the dispatcher's repo list and Ask me first, and Reset access cuts it off.

## Testing

- `test/gemini-orchestrator.test.ts`: tool capture and schemas, argument checks and asks, settings and policy, instructions sent once, the socket and bridge end to end (tokens, wrong token, release, other apps' token file and reset), the checkout lock through the real tools, the HTTP endpoint (Host, Origin and token checks, MCP calls, reset), JSON results Gemini CLI accepts, project folders (read dirs, `folders` on start_workspace, one writer per folder) and CLAUDE.md for Gemini and Codex.
- `test/gemini-orchestrator.e2e.test.ts`: the real Gemini CLI against a stand-in Gemini API on localhost. It checks that the Choo Choo tools are offered, the write tools aren't, and a tool call goes through the bridge. CI's Mac job installs Gemini CLI and runs it.
- Not yet tried in `npm run dev` with a real Gemini sign-in.

## Rollout

Both switches off by default. No migration: new fields are optional.

## Open questions

- Local network (Ben's other computers and phone over home Wi-Fi or VPN): a separate switch, off by default; TLS or a paired key exchange so the token never crosses the network in the clear; one pairing token per device, revocable one by one; the machine label shown on the other side. Then a WebSocket API for viewing and continuing sessions from another machine.
- A plan-first agent whose plan is approved starts editing even if another writer is running; the lock only checks at start and message time.

## Future work

- Codex as orchestrator; a "build busy" flag separate from writing; section-level memory edits; letting workers skip heavy repo MCP servers.
