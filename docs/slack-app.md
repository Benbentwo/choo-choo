# Setting up a Slack app for Choo Choo

Slack's MCP server only works with a registered Slack app ([decision 0027](decisions/0027-slack-sign-in-uses-a-pkce-slack-app.md)). If your Choo Choo build doesn't come with one, a Slack workspace admin creates an internal app once and everyone pastes its client ID into Settings > Integrations > Slack.

1. Go to https://api.slack.com/apps, choose **Create New App > From a manifest**, pick your workspace and paste the manifest below.
2. Install it to the workspace if Slack asks. An admin may need to approve it, and approve it for MCP.
3. Copy the **Client ID** from **Basic Information**. You don't need the client secret: PKCE is on, so Choo Choo never uses one.
4. In Choo Choo, open Settings > Integrations, paste the client ID under Slack, then **Sign in to Slack**.

```yaml
display_information:
  name: Choo Choo
  description: Lets Choo Choo agents search and read Slack for you.
oauth_config:
  redirect_urls:
    - http://localhost:53682/slack/callback
  scopes:
    user:
      - search:read.public
      - search:read.private
      - search:read.im
      - search:read.mpim
      - search:read.users
      - channels:history
      - groups:history
      - im:history
      - mpim:history
      - channels:read
      - groups:read
      - im:read
      - mpim:read
      - users:read
  pkce_enabled: true
settings:
  token_rotation_enabled: true
```

Notes:

- Turning PKCE on can't be undone without contacting Slack, which is why this should be a dedicated app.
- The scopes are read-only. Keep them in sync with `SCOPES` in `src/main/integrations/slack.ts`; sign-in asks for exactly that list.
- To build Choo Choo with a client ID baked in, set `CHOO_CHOO_SLACK_CLIENT_ID` when running `npm run build` or a `dist:*` script. For a dev run, the same variable works at runtime.
