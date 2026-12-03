# PRD: Suggested next prompts

| | |
|---|---|
| Status | Shipped |
| Owner | Choo Choo maintainers |
| Requested by | Ben, 2026-12-03 |
| Last updated | 2026-12-03 |

## Problem

In the Claude Code terminal, after a reply, the empty prompt shows a greyed-out guess at what you'll ask next, and Tab takes it. Choo Choo's message box showed nothing, so the common "now add tests", "commit this" follow-ups had to be typed every time. The request: "sometimes claude has suggest next prompts - is there a way to enable that?", with the condition that it stays aligned with the Agent SDK and doesn't add token-heavy work of our own.

## Goals

- After a Claude reply, the empty message box shows Claude Code's suggested next prompt as ghost text; Tab puts it in the box to send or edit.
- Use only the Agent SDK's own feature. No extra model calls from Choo Choo.
- One switch in Settings to turn it off.

## Non-goals

- Generating suggestions ourselves, or more than one.
- A recap of the session when you come back (decided against; the SDK's away summary isn't public).
- Codex chats: Codex has no such feature.

## User experience

- After the second and later turns of a chat, a moment after the reply finishes, the empty message box shows the suggestion in faint text with a small `Tab` key hint.
- Tab fills the box with it; Enter then sends it. Typing anything hides it; clearing the box shows it again. It never shows while Claude is working.
- The next message clears it, and the following reply brings a new one.
- Settings › General › Suggested next prompts (on by default) turns it off.

## Requirements

1. Pass `promptSuggestions: true` to `query()` when the setting is on, and nothing when it's off.
2. Keep reading the stream after `result` and keep Claude Code's input open until the `prompt_suggestion` message arrives, at most `SUGGESTION_WAIT_MS` (10 s). Closing the input right after the result cancels the suggestion (checked against Claude Code 2.1.335).
3. Don't wait when Claude Code won't send one: the session's first turn, a failed turn, plan mode, a stop, or a queued message.
4. While it waits, the chat reads as idle: a new message or Stop ends the wait at once, with no Stopped marker, and Restart when idle doesn't count it.
5. A new turn clears the old suggestion.

## Design

- `src/shared/promptSuggestion.ts`: `waitsForSuggestion`, `shownSuggestion`, `cleanSuggestion`, `SUGGESTION_WAIT_MS`.
- `src/main/agent.ts`: on `result`, a turn that waits sets `Running.lingering` and the chat to idle; `prompt_suggestion` saves `Chat.suggestion` and ends the wait. `isRunning`, `runningCount`, `send` and `stop` treat a lingering turn as finished.
- `src/renderer/src/components/Composer.tsx` passes the suggestion to `MarkdownInput`, which draws it as the CodeMirror placeholder; Tab fills the box.
- Setting: `Settings.promptSuggestions` (missing means on), in `SETTINGS_INDEX`.
- Claude Code also skips suggestions near the plan usage limit, and when `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION=false` or `promptSuggestionEnabled: false` is in the person's Claude Code settings. Choo Choo respects those.

## Compliance, privacy and security

- Uses the official Agent SDK option and an unmodified Claude Code ([decision 0001](../decisions/0001-official-claude-access-only.md)). The suggestion reuses the turn's prompt cache, so its cost is small, and it counts toward the person's own plan like any Claude Code request.
- Nothing new leaves the machine beyond what Claude Code sends for the suggestion itself.

## Testing

- `test/promptSuggestion.test.ts`: a stand-in Claude Code that, like the real one, sends the suggestion after the result only while its input is open. Covers the wait, a new message and Stop during the wait, first turns, the setting, and clearing.
- README GIF `prompt-suggestions`, recorded with the demo's stand-in `claude`, whose script turns take a `suggestion`.

## Rollout

On by default. Existing saves get it on, since a missing setting means on.

## Future work

- Enter on an empty box could send the suggestion directly, if people want that.
