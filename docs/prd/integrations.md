# PRD: Integrations

| | |
|---|---|
| Status | Notion shipped (PR #35); Slack in review; Linear not merged (PR #34 closed) |
| Requested by | Ben, 2026-11-06 |
| Last updated | 2026-12-02 |

## Problem

Work starts and ends in other tools: Linear and GitHub issues, Notion specs, Slack threads. Agents need to read that context and report back, and people want to add plugins and add-ons without editing config files.

## Goals

- Connect Linear, Notion and other services, plus Claude Code plugins and add-ons, from Settings.
- Start a workspace from a Linear issue the way you can from a GitHub issue or PR today.
- Connected services are available to agents as tools (MCP).

## Non-goals

- Pasted API tokens, for now (see [decision 0003](../decisions/0003-oauth-for-integrations.md)).
- A Choo Choo server that brokers integrations.

## User experience

Settings > Integrations lists available services with a Connect button. Connect opens the service's OAuth sign-in in the browser and returns to Choo Choo. Connected services show their account and a Disconnect button. The new-workspace composer can then pick a Linear issue as a source.

## Requirements

1. Sign-in uses OAuth. No pasted-token fields.
2. Tokens are stored in the macOS Keychain, never in `state.json`, shares, transcripts or telemetry.
3. Prefer each service's official remote MCP server where one exists, passed to agents through the SDK's `mcpServers` option.
4. Integrations are off until connected; nothing changes for people who don't use them.

## Design

`src/main/integrations/`:

- `oauth.ts`: PKCE helpers and `startLoopback()`, a one-shot `127.0.0.1` listener for the OAuth redirect. Its redirect URI is known before the browser opens, so dynamic client registration can use it.
- `tokens.ts`: per-service auth encrypted with `safeStorage` in `userData/data/integrations.json`.
- `index.ts`: the `Provider` registry and the `integrations:*` IPC. Settings > Integrations renders one row per provider.
- `mcpOAuth.ts` and `mcpClient.ts`: sign-in to a hosted MCP server (discovery, dynamic client registration, PKCE, refresh) and a small Streamable HTTP tool caller.
- `notion.ts`: signs in to `mcp.notion.com`, so no Notion app or secret is needed. Adds a `notion` workspace source (search or paste a link; the page is the fenced first-prompt brief) and passes the server to agents as `mcpServers.notion` unless `notionAgentTools` is off.
- `slack.ts`: signs in to `mcp.slack.com`. Slack has no dynamic client registration, so it needs a Slack app with PKCE on ([decision 0027](../decisions/0027-slack-sign-in-uses-a-pkce-slack-app.md), [setup](../slack-app.md)). The client ID comes from Settings (`slackClientId`), then `CHOO_CHOO_SLACK_CLIENT_ID`, then the build (`__SLACK_CLIENT_ID__`). The redirect is fixed at `http://localhost:53682/slack/callback` because Slack matches registered URLs. It asks for read-only user scopes (search, history, channel and people lists; no `chat:write`). Adds a `slack` workspace source (paste a message link; the thread is the fenced first-prompt brief) and passes the server to agents as `mcpServers.slack` unless `slackAgentTools` is off. Tokens rotate; with PKCE Slack expires refresh tokens after 30 days, so people sign in again about monthly.

### Slack

- Settings > Integrations > Slack: a client ID field (when not signed in) and Sign in. Signed in, a checkbox gives agents Slack tools.
- New workspace > source > Slack: paste a link to any message in a thread (Slack's Copy link). A reply's link reads the whole thread.
- Agents can search and read Slack but not post, react or create channels. Posting would need `chat:write` in `SCOPES` and the app manifest, and a reason to let an agent speak as you.
- A Slack digest (catch me up on what I missed) is an automation whose prompt asks for one; with Slack connected its runs have Slack's tools.

## Open questions

- Which services first? Linear and Notion were named; Slack followed.
- Slack: one published (Marketplace) Choo Choo app, or an internal app per Slack workspace? Slack's MCP server only serves Marketplace or internal apps.
- Slack: should agents be able to post (as you), with a confirmation, or stay read-only?
- ~~How do plugins and add-ons map onto Claude Code's own plugin system?~~ Answered: an add-on is a Claude Code plugin plus a Choo Choo manifest; see [Add-ons](add-ons.md).
- When do pasted tokens become acceptable (enterprise setups without OAuth apps)?
