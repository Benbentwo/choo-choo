# 0027: Slack sign-in uses a Slack app with PKCE

| | |
|---|---|
| Status | Proposed |
| Date | 2026-12-02 |
| Decided by | Ben (to confirm) |

## Context

[Decision 0003](0003-oauth-for-integrations.md) says integrations sign in with OAuth and prefer hosted MCP servers. Notion's MCP server supports dynamic client registration, so Choo Choo registers itself on the fly. Slack's MCP server (`mcp.slack.com`) does not: every client must be backed by a registered Slack app, and only Marketplace-published or internal apps may use it. Slack's normal OAuth needs a client secret, which an open-source desktop app can't keep. Slack added PKCE for desktop apps: turning it on makes the app a public client with no secret, allows `http://localhost` redirects, and makes refresh tokens expire after 30 days.

## Decision

Slack signs in with OAuth + PKCE against a Slack app that has PKCE turned on. No client secret ships in the app. The app's client ID comes from, in order: Settings > Integrations (`slackClientId`), the `CHOO_CHOO_SLACK_CLIENT_ID` environment variable, or the build (`CHOO_CHOO_SLACK_CLIENT_ID` at build time). [docs/slack-app.md](../slack-app.md) has the manifest. The scopes are read-only for now.

## Consequences

- Someone has to create the Slack app. A team can create an internal app in its own Slack workspace and paste its client ID; official builds could ship a Marketplace app's ID.
- A client ID field in Settings is not a pasted token: client IDs are public, and the token still comes from OAuth.
- The redirect port is fixed (53682) because Slack matches registered redirect URLs. If something else uses it, sign-in says so.
- People sign in again about every 30 days, when the refresh token expires.

## Alternatives considered

- **Bot token pasted in Settings**: ruled out by 0003, and a bot token reads as the bot, not the person.
- **A Choo Choo server that holds the secret**: out of scope (Integrations PRD non-goal).
- **Our own Slack Web API client instead of the MCP server**: more code to keep up, and agents would need a separate tool server anyway.
