# 0028: Remote start is local only; cloud agents hand off through GitHub

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-03 |
| Decided by | Ben |

## Context

[0027](0027-remote-start-local-mcp-server.md) put Remote start on 127.0.0.1 and left reaching it from claude.ai to a tunnel the person runs. Ben's goal is letting Claude Duet start workspaces, and he expected the server to be local only. Duet and claude.ai connectors run on Anthropic's servers and can only call public HTTPS URLs, so a server nothing outside the computer can reach is out of their reach by design.

## Decision

- Remote start answers only requests addressed to 127.0.0.1, localhost or [::1]. A tunnel forwards a public hostname, so its requests are refused (403). Requests with any browser `Origin` are refused too.
- Settings, docs and the README describe it for local clients (Claude Code, Claude Desktop, local agents). Tunnel instructions are gone.
- Cloud agents such as Claude Duet hand work to Choo Choo through GitHub: they open a labelled issue, and an automation on "A new issue is opened" with that label has the orchestrator start the workspace. This needs no new code and no inbound port.

## Consequences

- Nothing outside the computer can start agents on it through Choo Choo, even if the URL leaks.
- Duet's hand-off waits for the two-minute GitHub poll and the task text lives in an issue (private repos keep it private).
- 0027's tunnel bullet no longer applies; the rest of 0027 (off by default, token, plan mode, existing `createWorkspace` path) stands.

## Alternatives considered

- **Keep the tunnel option**: lets Duet call the server directly, but the only protection is a secret URL on the public internet.
- **A Notion inbox that Choo Choo polls**: also local only, but new polling code and Notion becomes a queue.
