# 0027: Remote start is a loopback MCP server with a secret URL

| | |
|---|---|
| Status | Accepted; tunnel access replaced by [0028](0028-remote-start-local-only.md) |
| Date | 2026-12-03 |
| Decided by | Ben and the Remote start thread |

## Context

Ben wants Claude (as a claude.ai custom connector) to start Choo Choo workspaces from Slack and Notion asks, without setting up a Slack or Notion app. Choo Choo is a desktop app with no hosted service ([0004](0004-no-server-git-for-sharing.md)). claude.ai custom connectors call remote MCP servers over HTTPS from Anthropic's servers and can't send custom headers; they support no auth or OAuth.

## Decision

- Choo Choo runs a small MCP server (Streamable HTTP, JSON responses) inside the app, **off by default**, bound to **127.0.0.1** only.
- Access needs a 32-byte random token, in the URL path (`/mcp/<token>`) for claude.ai or as a bearer header for clients that can send one. Requests without it get 404.
- Reaching it from claude.ai is the person's choice of tunnel (Cloudflare Tunnel, Tailscale Funnel, ngrok). Choo Choo never opens a public port or runs a hosted relay.
- The server only starts workspaces through the existing `createWorkspace` path and reads back the ones it started.

## Consequences

- No Choo Choo server and no new accounts; 0004 still holds.
- The URL is a credential. Anyone with it can start agents on the machine, so plan mode is the default for remote workspaces and the token can be rotated in one click.
- It only works while the app is open and the tunnel is up.

## Alternatives considered

- **OAuth on the connector**: the right answer for shared or multi-user servers, but heavy for one person's laptop. Revisit if that changes.
- **A GitHub label that an automation picks up**: no new code, but slower (polling) and every request becomes a public-ish issue.
- **A hosted relay**: contradicts 0004 and would hold people's tasks on a Choo Choo service.
