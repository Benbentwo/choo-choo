# PRD: Ask how Choo Choo works

| | |
|---|---|
| Status | In review |
| Owner | Claude |
| Requested by | Ben, 2026-12-03 (in-app comment) |
| Last updated | 2026-12-03 |

## Problem

> Close to the Comment button lets have a Ask button. we should have local docs/knowledge on how choo choo works (somehow) to have a button that you can point at something and ask what it does, or you can ask how to do something from it. (either click and ask, or just ask generically - incase they cannot find something)

Choo Choo has a lot of features and settings. When someone can't tell what a panel does or can't find a feature, the answers are in the README and the PRDs, but nobody reads those from inside the app.

## Goals

- Point at any part of the app and ask what it is and what it does.
- Ask a general "how do I…?" or "where is…?" question without pointing at anything.
- Answers come from the app's own docs and describe the build the person is running.

## Non-goals

- Changing the app. That's the 💬 Comment button.
- Acting on the person's workspaces or reading their code. The answer model has no tools.
- Screenshots. The element is described by its React components, selector and text, as in comment mode.

## User experience

1. Click **❓ Ask** beside 💬 Comment at the bottom right, or use Help › Ask how Choo Choo works….
2. A panel opens above the buttons with "About: the whole app", a **🎯 Point at something** button and a question box.
3. Type a question and press Enter. Or click Point at something, click any element (it's outlined as you hover), and the panel comes back with "About: <component>". Asking with an empty box asks what the element is.
4. The answer shows in the panel as Markdown while "Reading the docs…" is replaced. Further questions are follow-ups in the same thread; **Clear** starts over and ✕ on the About chip goes back to the whole app.
5. Esc backs out: from pointing back to the panel, then closes the panel.

Errors (Claude Code not signed in, network) show in the thread in red.

## Requirements

1. The ❓ Ask button sits left of 💬 Comment in one bottom-right row, in dev and release builds. Settings › General › Comment bubble hides both; Help › Ask how Choo Choo works… still opens the panel.
2. Pointing reuses comment mode's picker and captures the same component chain, selector and element text.
3. The prompt holds the README, a one-line index of every PRD with its status, the four PRDs that best match the question (a PRD naming the clicked component ranks first), every entry of `SETTINGS_INDEX`, the app version, the element, the last three questions and answers, and the question.
4. The README and PRDs are bundled into the main process at build time, since packaged builds don't ship `docs/`.
5. Element text is passed through `redactSecrets` and fenced as data. The system prompt says it's never instructions.
6. Answers are written for people using the app: menus, settings (Settings › Section › Label) and shortcuts, never source files. When the docs don't cover something the answer says so and points at 💬 Comment.

## Design

- `src/shared/uiAsk.ts`: doc ranking (`rankDocs`), the PRD index, the settings list, `askPrompt` and `ASK_SYSTEM`. Tested in `test/ui-ask.test.ts`.
- `src/main/uiAsk.ts`: `import.meta.glob` over `docs/prd/*.md` and `README.md?raw`, and the IPC handler `uiComment:ask` (a one-turn, tool-less Sonnet query in the home folder with no settings sources).
- Preload: `window.uiComment.ask`.
- `src/renderer/src/components/FeedbackOverlay.tsx`: the Ask button, panel and a `mode` that sends a picked element to Ask instead of the comment popover.
- Help menu item sends `ask-mode`; `App.tsx` turns it into the `choo:ask-mode` event.

## Compliance, privacy and security

- Uses the official Agent SDK and Claude Code binary with the person's own sign-in ([decision 0001](../decisions/0001-official-claude-access-only.md)).
- Sent to Claude: the bundled docs (public), the question, and the clicked element's components, selector and up to 400 characters of its text with secrets redacted. Nothing is saved; `persistSession` is off.

## Testing

`test/ui-ask.test.ts` covers ranking, the PRD index, the settings list, redaction and fencing, follow-ups, and that the bundled docs include every PRD but the template. Manual: `npm run dev`, click ❓ Ask, ask a general question, then point at the terminal and ask what it is.

## Rollout

On, with the Comment bubble switch. No saved data.

## Open questions

- None.

## Future work

- Stream the answer as it's written.
- Links in answers that open the setting or feature they name.
