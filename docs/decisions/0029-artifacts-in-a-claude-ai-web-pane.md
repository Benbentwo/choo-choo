# 0029: Claude artifacts show in claude.ai's own page, in a locked-down pane

| | |
|---|---|
| Status | Accepted |
| Date | 2026-12-07 |
| Decided by | Ben and the build thread |

## Context

People share claude.ai artifacts (interactive pages Claude made) as links, and teams use them as live pictures of their work, such as a milestone's tickets and what blocks what. Ben asked for them to open inside Choo Choo, including private and org-shared ones, and for add-ons to be able to show them.

There is no public API for artifacts. A private or shared artifact only opens for someone signed in to claude.ai. [Decision 0001](0001-official-claude-access-only.md) says Choo Choo never shows its own Claude login and never reads or handles Claude tokens.

## Decision

Artifacts open as claude.ai's own web page in an Electron `<webview>`, the way a browser tab would show them:

- The pane uses its own persisted session (`persist:claude-artifacts`). The person signs in on claude.ai's own sign-in page, in that pane or a sign-in window on the same session. The app has no sign-in form of its own and never reads the session's cookies or storage. Sign out clears the session.
- No script is injected into the page, and the app neither reads what it shows nor drives it. It's a person looking at a web page, not automated access.
- `<webview>` exists only in the app window's own top frame (Electron doesn't define it in child frames, checked on Electron 45), so add-on frames can't make one, let alone script it.
- Every webview is checked as it attaches (`will-attach-webview` in `src/main/artifacts.ts`): only that session, only a claude.ai page, no preload, no Node, sandboxed, context isolated.
- The pane's main frame stays on claude.ai, claude.site and claudeusercontent.com. Other links open in the default browser. Sign-in steps on other sites (Google, Apple, a company's single sign-on) go to a separate sign-in window, which allows any https page and closes once it's back on claude.ai. Popups from that window (Google, Apple) open as real popups on the same session, because they hand their result back to the page that opened them.
- Frames inside the page are left to claude.ai's own Content-Security-Policy, which already limits them.
- Pages may write to the clipboard and go full screen; every other permission is refused.
- The pane's user agent drops the `Electron/…` and app tokens, because some sign-in providers refuse browsers that name Electron. It is Chromium, and says so.
- Add-ons can only ask the app to open an artifact link (`choo.ui.openArtifact`, permission `artifacts:open`). They can't see the page or the sign-in.

## Consequences

- Private, shared and published artifacts work as they do on claude.ai, including their own interactivity and data.
- Agents are untouched: they still run through the Agent SDK and Claude Code with their own sign-in. Signing in to claude.ai here doesn't sign Claude Code in, and the other way round.
- Email sign-in sends a link that opens in the default browser. The pane offers "Paste email link" to finish signing in on its own session instead.
- If claude.ai ever refuses embedded browsers, the pane shows its error and "Open in your browser" still works.

## Alternatives considered

- **Fetch the artifact's code and render it ourselves**: needs the person's claude.ai credentials in the app, which 0001 rules out, and there's no public API.
- **An iframe in the app window**: claude.ai forbids framing (`frame-ancestors`), and it would share the app's session.
- **Open in the default browser only**: what links did before. Keeps nothing next to the work, and add-ons can't place it beside their page.
