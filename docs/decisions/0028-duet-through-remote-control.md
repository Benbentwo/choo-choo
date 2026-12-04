# 0028: Claude Duet reaches Choo Choo through a Remote Control session

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-04 |
| Decided by | Ben |

## Context

Ben wants Claude Duet to start workspaces and hand work to projects and threads. Duet runs in Anthropic's cloud and only calls internet-reachable connectors. An MCP server exposed through a tunnel (PR #213) was merged and then reverted (PR #216): a server that the internet can reach on Ben's computer is too much risk. Duet suggested Claude Code Remote Control instead.

## Decision

Choo Choo runs a long-lived `claude remote-control` session, the "Choo Choo dispatcher", when Settings › Integrations › Claude Duet is on. It connects out to Anthropic under the person's sign-in. Its only tools are Choo Choo's, through a stdio bridge to a local socket. Choo Choo never opens a network port for Duet.

## Consequences

- No inbound port, no tunnel, no token that the internet could use.
- Anyone signed in to the person's Claude account can drive the dispatcher. The repo allowlist, plan mode and Ask me first are the limits.
- It depends on Duet finding and messaging Remote Control sessions, which Anthropic doesn't document yet.
- The dispatcher needs the computer awake and Choo Choo open.

## Alternatives considered

- **MCP server behind a tunnel**: reverted in #216.
- **GitHub issue hand-off** (Duet files a labelled issue, an automation starts a workspace): no code, but slow and limited to new workspaces. Still the fallback if Duet can't reach Remote Control.
