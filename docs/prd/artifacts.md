# PRD: Claude artifacts, live

| | |
|---|---|
| Status | In review |
| Owner | Build thread |
| Requested by | Ben, 2026-12-07 |
| Last updated | 2026-12-09 |

## Problem

Teams keep pictures of their work as claude.ai artifacts: a milestone's tickets and what blocks what, a dashboard, a design sketch. Today an artifact link in a chat opens the default browser, away from the work it describes, and add-ons have no way to show one. Ben: "my coworker has a claude artifact as a visual plan for a milestone (a bunch of tickets). it would be VERY cool to have a way to incorporate this into choo choo."

## Goals

- An artifact link in chat opens the artifact, live and interactive, in a tab beside the chat.
- Private and shared artifacts work after one sign-in to claude.ai, on claude.ai's own page.
- Add-ons can open an artifact, beside their page, so a plan add-on can show a team's visual plan.
- The embedded page is sandboxed and can't leave claude.ai or reach the app.

## Non-goals

- Reading, scripting or passing data into an artifact. The app treats it as a web page a person looks at ([decision 0029](../decisions/0029-artifacts-in-a-claude-ai-web-pane.md)).
- Embedding inside an add-on's own frame. Add-ons open a pane or tab; they never host the page.
- Creating or editing artifacts, or any other claude.ai page (chats, projects).

## User experience

- **Links.** A claude.ai artifact link in a reply or in your own message is recognized: `claude.ai/artifact/<id>`, `claude.ai/public/artifacts/<id>`, `claude.ai/code/artifact/<id>`, `claude.ai/cowork-artifact?shared=<id>` and `claude.site/artifacts/<id>`. A bare link shows as a pill with the artifact icon, named "Claude artifact" until the page has loaded once, then by its title. Clicking opens it; ⌘-click (Ctrl-click) opens the browser instead.
- **Where it opens.** In the chat's workspace, as a tab next to the diff and file tabs, titled with the page's title. From outside a workspace (Home, an add-on page), it joins the focused workspace's tabs, or gets a pane of its own. An add-on page asking with `beside` gets a pane next to the page.
- **The tab.** A thin toolbar: back, forward, reload, the address, Sign in…, Copy link, Open in your browser. The page fills the rest; the message box stays below, as with file tabs. Switching to the chat and back keeps the page loaded (no reload, same scroll and state). Closing the tab unloads it.
- **Signing in.** Not signed in, claude.ai shows its own sign-in page in the tab, with a strip above it: Sign in (opens claude.ai's sign-in in a small window on the same session) and Paste email link (email sign-in sends a link that would open the browser; pasting it here signs in this session). When the window gets back to claude.ai past the sign-in pages, it closes and every artifact tab reloads signed in. Google, Apple and single sign-on happen in that window.
- **Settings › Integrations › Claude artifacts.** "Open artifact links in Choo Choo" (on by default; off, links open the browser as before), Sign in to claude.ai, and Sign out (forgets the sign-in and everything claude.ai stored here).
- **Links inside the page.** Another artifact opened in a new window from the page opens as another tab. Any other site opens in the default browser.

## Requirements

1. Artifact links parse with `parseArtifactLink` (`src/shared/artifacts.ts`): https only, no userinfo or port, claude.ai, www.claude.ai or claude.site, and one of the paths above.
2. Tabs are layout docs `{ kind: 'artifact', path: <url> }` (`src/shared/layout.ts`), opened, moved, split and closed like file tabs. Panes outside a workspace are `{ kind: 'artifact', url }` views.
3. Every artifact tab of a group stays mounted while another tab shows; only the shown one is visible.
4. Webviews may attach only with partition `persist:claude-artifacts` and a src the pane may show; preload is removed and Node, sandbox, context isolation and web security are forced.
5. The pane's main frame may only load https pages on claude.ai, claude.site, claudeusercontent.com and their subdomains. A refused navigation opens the default browser, or the sign-in window when the pane is on a claude.ai sign-in page.
6. The sign-in window uses the same session, allows only https in its main frame, and closes once it's on claude.ai off the sign-in pages. Its popups (Google, Apple sign-in) open as real popups on the same session, https only, so they can hand their result back to the claude.ai page that opened them; they close with the window. A sign-in popup from the pane can't reach its opener, so the pane opens the sign-in window on its current sign-in page instead.
7. Only clipboard writes and full screen are granted to pages; everything else is refused.
8. The app never reads the session's cookies or storage, and injects no script.
9. `choo.ui.openArtifact(url, { beside? })` needs the `artifacts:open` permission and refuses anything that isn't an artifact link.

## Design

- `src/shared/artifacts.ts`: link parsing, which hosts the pane may show, sign-in pages, a plain user agent, labels.
- `src/main/artifacts.ts`: the session (user agent, permission handlers), the `will-attach-webview` check on every window, the pane's navigation and popup rules, the sign-in window, sign out. The app's general rule that sends web links to the browser (`src/main/index.ts`) skips contents on this session. The main window has `webviewTag: true`.
- IPC: `artifacts:sign-in` (optional URL, resolves true once signed in), `artifacts:sign-out`; events `artifact:open` (a link to show, optionally beside an add-on page) and `artifact:signed-in` (panes remount).
- Renderer: `ArtifactView` creates the `<webview>` itself (so `partition` and `allowpopups` are set before it loads) and draws the toolbar; titles go to `artifactTitles` in the store for tabs and pills. `openArtifact()` in the store picks the tab or pane. `ChatLink` renders artifact links (`ArtifactAnchor`), using the `ChatWorkspace` context from `ChatView` to know the chat's workspace.
- Add-ons: `ui.openArtifact` in `src/main/addonApi.ts`, `choo.ui.openArtifact` in the client (`src/main/addonClient.ts`), permission text in `src/shared/addons.ts`.

## Compliance, privacy and security

- Claude access: agents are untouched. The pane is claude.ai's own website, signed in on claude.ai's own page; Choo Choo shows no login of its own and never reads or handles the sign-in ([decision 0001](../decisions/0001-official-claude-access-only.md), [decision 0029](../decisions/0029-artifacts-in-a-claude-ai-web-pane.md)).
- Data: the page talks to claude.ai as a browser tab would. Nothing is sent anywhere by Choo Choo itself.
- The session's cookies live in Choo Choo's data folder, like any browser profile, and Sign out clears them.

## Testing

- `test/artifacts.test.ts`: link parsing (and lookalikes refused), pane hosts, sign-in pages, user agent, tabs and panes in the layout.
- `test/addons.test.ts`: `ui.openArtifact` permission, `beside`, refusals.
- README GIF `artifacts` (`scripts/demo/record.cjs`): source builds read `CHOO_DEMO_ARTIFACTS`, which answers artifact links from `scripts/demo/artifacts/<id>.html` on the artifact session, so the recording needs no sign-in or network.
- Not covered by CI: a real claude.ai sign-in (Google, email link, single sign-on). Try it by hand after merging.

## Rollout

On by default (`Settings.artifactLinksInApp`). No migration: older saves without the field count as on.

## Open questions

- Whether claude.ai's Google sign-in accepts the pane. If not, email link or single sign-on still work, and Open in your browser always does.

## Future work

- A Plan board field for a plan's visual artifact, with a button that opens it beside the board.
- Pin an artifact to a project's sidebar.
