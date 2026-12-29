# 0036: Choo Choo's tools reach other agents over a private socket, and over HTTP on 127.0.0.1 only when switched on

| | |
|---|---|
| Status | Proposed |
| Date | 2026-12-29 |
| Decided by | Ben (picked Gemini as project brain plus outside apps, 2026-12-29; asked for an opt-in authenticated local server ready for other machines later) |

## Context

Orchestrator tools only existed inside the Agent SDK, so only Claude Code could use them. Ben wants Gemini to run projects and other agent apps (Antigravity) to drive Choo Choo. Remote start (#213) opened an inbound server and was reverted (#216); the Claude Duet dispatcher (0028) already serves Choo Choo tools to Claude Code over a token-checked local socket with a stdio bridge. Ben later asked that the server be shaped so his other computers and phone can reach it over his home network or VPN in a later step.

## Decision

- Choo Choo serves its tools over MCP on one Unix socket (a named pipe on Windows), mode 0600, in its app data folder. Clients start a small stdio bridge that connects and sends a token first. Tokens for orchestrator turns last one turn; the token for other apps lives in a 0600 file the bridge reads.
- For apps that only connect to a URL, a second switch (off by default, and only under the other-apps switch) adds Streamable HTTP on `127.0.0.1:<port>/mcp`. It binds the loopback address only, needs `Authorization: Bearer <other-apps token>`, refuses any request with an `Origin` header (web pages) and any `Host` that isn't `127.0.0.1`, `localhost` or `[::1]` (DNS rebinding). Reset access replaces the token for both.
- Each server reports a machine label (Settings, default the computer's name) so a client that talks to more than one Choo Choo can tell them apart.
- Listening on the local network is not built. Plain HTTP would send the token in the clear on the network. It needs its own switch (off by default), TLS or a paired key exchange, a per-device pairing token that can be revoked one by one, and the same Origin rule. The label and the token-per-caller shape are there so that step adds to this server instead of replacing it.
- Gemini CLI gets the servers from workspace settings in a folder Choo Choo owns, and its write tools are denied with a `--policy` file.

## Consequences

- Any MCP client that can start a command can connect; with the HTTP switch on, URL-only clients can too.
- A process running as the same user that reads the token file, or holds the HTTP entry, can call the tools, which is the same trust level as the person's own files. Another local user can reach the port but not without the token.
- Choo Choo must be open for the tools to answer.

## Alternatives considered

- **HTTP on all addresses now, with a token**: the token would cross the network unencrypted; wait for pairing and TLS.
- **HTTP on 127.0.0.1 on by default**: a port is reachable by every local process; most clients can start the bridge, so the port stays opt-in.
- **Gemini CLI system settings file**: Gemini CLI skips it unless root owns the file and its folders.
- **A Gemini CLI extension in `~/.gemini/extensions`**: it would show up in every Gemini session the person runs.
