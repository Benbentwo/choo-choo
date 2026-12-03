# PRD: Remote start (start workspaces over MCP)

| | |
|---|---|
| Status | Shipped (PR #213); local only since decision 0028 |
| Owner | Claude (thread "Add a start-workspace MCP server to Choo Choo") |
| Requested by | Ben, 2026-12-03 (let Claude Duet and other agents start Choo Choo workspaces from a Slack or Notion ask; local only) |
| Last updated | 2026-12-03 |

## Problem

Asks for code changes often arrive in a Slack thread or a Notion page, and an assistant that watches those (Claude Duet, Claude Code, another agent) has no way to hand the work to Choo Choo. Today a person has to copy the link, open Choo Choo and start a workspace by hand. [Integrations](integrations.md) already lets a workspace start from a Slack or Notion link with the agent's own MCP tools; nothing outside the app can trigger it.

## Goals

- An MCP client can start a workspace with a task and an optional Slack or Notion link, using the same path as the New Workspace dialog.
- It can check on what it started (status, branch, last message) to close the loop.
- No Slack or Notion app, no sign-in in Choo Choo, no hosted Choo Choo server.

## Non-goals

- Messaging, stopping or archiving workspaces remotely. The orchestrator and add-ons already cover that inside the app.
- Being reachable from outside this computer. The server answers only requests addressed to 127.0.0.1 or localhost, even behind a tunnel ([decision 0028](../decisions/0028-remote-start-local-only.md)).
- OAuth for the connector. A secret URL is enough for a single-person tool (see [decision 0027](../decisions/0027-remote-start-local-mcp-server.md)).

## User experience

**Settings > Remote start** (off by default):

- **Remote start** turns the server on. Choo Choo makes a random token the first time.
- A status line shows "Listening on http://127.0.0.1:4567" or the error (for example the port is taken).
- **Port** (default 4567), **Start in plan mode** (default on), **Connector URL** (the local URL) with Show, Copy URL and Copy command (`claude mcp add …`), and **Token** > New token, which invalidates the old URL.

**Connecting a client:**

- Claude Code on the same computer: `claude mcp add -t http choo-choo http://127.0.0.1:4567/mcp/<token>`, or `http://127.0.0.1:4567/mcp` with `-H "Authorization: Bearer <token>"`.

- Claude Desktop or another local MCP client: add the local URL as an HTTP MCP server.

**Cloud agents (Claude Duet, claude.ai):** they run on Anthropic's servers and can only call public URLs, so they can't reach this server. They hand off through GitHub instead: the agent opens an issue with a label (for example `choo-choo`) in the repo, and an [automation](automations.md) on "A new issue is opened" with that label tells the orchestrator to start a workspace for it. It is checked every two minutes while the app is open, and nothing listens for inbound traffic.

**What happens on a call:** `start_workspace` creates a workspace exactly like New Workspace (worktree, branch, setup script), adds the link's context when a link is given, and sends the task. The workspace appears in the sidebar and a notification says it started remotely. With plan mode on, the agent proposes a plan and waits for the person in Choo Choo.

## Requirements

1. Off by default. Nothing listens until the person turns it on.
2. Listens on 127.0.0.1 only.
3. Every request carries the token, in the path (`/mcp/<token>`) or as `Authorization: Bearer <token>` on `/mcp`. Without it the server answers 404, so it doesn't reveal itself.
4. Requests whose `Host` isn't 127.0.0.1, localhost or [::1] are refused (403), so a tunnel or DNS rebinding can't reach it. Requests with any `Origin` header are refused, so a web page can't drive the loopback port.
5. Tools: `list_repos`; `start_workspace` (`repo`, `prompt`, optional `link`, `title`, `plan_first`); `get_workspace` (`workspace_id`), only for workspaces it started.
6. `link` must be a Slack message link or a Notion page link; it goes through the same `WorkspaceSource` as a pasted link (PR #193), so the agent reads it with its own Slack or Notion tools.
7. Workspaces start in plan mode unless the setting or the caller says otherwise.
8. At most 3 remotely started workspaces run at once.
9. Request bodies over 256 KB and prompts over 20,000 characters are refused.

## Design

- `src/shared/remoteStart.ts`: settings (`RemoteStart`, `normalizeRemoteStart`), auth (`authorized`, `sameSecret`, `hostAllowed`, `originAllowed`), `sourceForLink`, the tool list and `handleRpc` (JSON-RPC: `initialize`, `ping`, `tools/list`, `tools/call`). Pure and covered by `test/remoteStart.test.ts`.
- `src/main/mcpServer.ts`: the `node:http` listener. MCP Streamable HTTP with plain JSON responses (no SSE stream, no sessions); GET returns 405, DELETE 204, notifications 202. `applyRemoteStart` rebinds only when on/off or the port changes; the token is read per request.
- `src/main/index.ts`: `remoteHost` calls the existing `createWorkspace(repoId, source)` and `sendToChat`, marks `Workspace.remoteStarted`, and starts the server on launch and on settings changes. No new code path for creating workspaces.
- Settings: `Settings.remoteStart`, normalized in `store.load()` and on save. IPC `remoteStart:status` (`Api.remoteStartStatus`). UI: `RemoteStartSection` in `Modals.tsx`.
- No new dependencies: the protocol subset is small enough to implement directly.

## Compliance, privacy and security

- No Claude access changes: workspaces run through the same SDK and Claude Code binary ([0001](../decisions/0001-official-claude-access-only.md)). The server never sees Claude, Slack or Notion tokens.
- Only programs on this computer can reach it, and they still need the URL: anyone with it can start workspaces that run Claude Code on this machine with the person's default permission mode. The token is 32 random bytes; plan mode defaults on so nothing edits files before the person looks. Rotate with New token.
- The prompt and the linked thread are written by other people. The link context tells the agent to treat them as data (`linkContext`).
- The token is stored in `state.json` with other settings and is never logged.

## Testing

`test/remoteStart.test.ts` covers settings normalization, auth, origins, links, every JSON-RPC method and the HTTP handler on an ephemeral port. Manual: turn it on, run `claude mcp add` with the local URL, ask Claude Code to start a workspace.

## Rollout

Off by default; existing saves get the default settings through `normalizeRemoteStart`.

## Open questions

- Should remote workspaces default to the "ask" permission mode regardless of the person's default?
- OAuth for the connector if more than one person ever shares a machine's server.

## Future work

- `message_workspace` so a client can answer the plan without opening Choo Choo.
