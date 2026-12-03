# PRD: Chat outline and jump to latest

| | |
|---|---|
| Status | In progress |
| Owner | Claude |
| Requested by | In-app comment, 2026-12-01 |
| Last updated | 2026-12-02 |

## Problem

> It would be good to have a little sidebar on the left of this view for a thread to see the table of contents on the left so you can view different parts of the chat, and then an arrow at the bottom to go down to the most recent message.

Long chats (project threads especially) run to many screens of replies and tool calls. Finding an earlier request means scrolling and reading, and once you've scrolled up the only way back is to scroll down again.

## Goals

- See the shape of a chat at a glance and jump to any of your messages.
- Get back to the latest message in one click.

## Non-goals

- Headings from Claude's replies in the outline. Your messages are the natural chapters; reply headings would make the list long and noisy.
- A setting to turn the outline off. It's a few pixels wide and only appears when there's more than one message.

## User experience

- **Outline.** A slim rail on the chat's right edge, vertically centred, with a short tick for each message you sent. The tick for the message you're reading is longer and in the accent colour; at the bottom of the chat that's the latest one. Hovering the rail (or tabbing into it) opens a floating list to its left, headed "In this chat", naming each message by its first line (cut at 80 characters). Clicking a tick or a line scrolls that message to the top, and the list closes once the pointer leaves. The rail and list are capped at 60% of the window height.
  - Button prompts show the button's name (Review code, Create PR…), and a message with only images shows "Image".
  - Messages the app sent on its own are left out: Choo Choo's automatic updates to an orchestrator, advisor messages, and the message that resumes a chat after a restart. They aren't chapters you wrote, and a busy orchestrator's updates used to bury your own messages.
  - Shown when the chat has two or more messages. It's narrow enough for any pane, including a split one, so it no longer needs a wide window.
  - Messages folded behind a `/clear` divider join the outline when Show earlier messages is open.
- **Jump to latest.** When you've scrolled more than 80 px up from the bottom, a round down-arrow button floats at the bottom of the chat. Clicking it goes to the end and the chat follows new output again. Switching chats starts at the bottom with the arrow hidden.

## Requirements

1. The outline lists messages the person sent, in order, skipping unsent ones and ones the app sent (automatic updates, advisor, resume after restart).
2. Clicking an outline tick or line scrolls that message into view.
3. The outline hides when there are fewer than two messages.
4. The jump arrow shows only while scrolled away from the bottom and scrolls to the latest message when clicked.

## Design

- `src/renderer/src/chatOutline.ts`: `chatOutline(items)` builds the entries; `buttonAction` (moved from `ChatView.tsx`) names button prompts.
- Layout: a full-height column took 208 px from every wide chat and truncated most labels to a few words. ChatGPT and Claude's desktop app (as of late 2026, to our knowledge) have no built-in per-chat outline, only scrolling and a jump-to-latest arrow, so there's no pattern to copy from them. The rail follows the page-outline pattern in document editors such as Notion: always-visible ticks that cost almost no width and show the chat's shape, with the full labels a hover away.
- `src/renderer/src/components/ChatView.tsx`: `ChatOutline` is absolutely positioned over the scroller's right edge, beside `JumpToLatest`; the list opens with CSS `group-hover` / `group-focus-within`. User messages carry `data-item-id` as scroll anchors. `ChatOutline` and `JumpToLatest` each listen to the scroller themselves (`useScrollFrame`, at most once a frame) and hold their own state, so scrolling never re-renders the transcript; `ChatView` still only updates its `stick` ref.

## Compliance, privacy and security

Renderer only. No data leaves the machine.

## Testing

`test/chatOutline.test.ts` covers labels and filtering. Manually in `npm run dev`: a long orchestrator chat with automatic updates (they shouldn't be listed), hover the rail and click a line, click a tick, tab into the rail to open the list, scroll up and use the arrow, split the pane and check the rail clears the message bubbles.

## Rollout

On for everyone; nothing to migrate.

## Open questions

- Should the rail mark where Claude's long replies are (tick spacing by height, like a minimap) rather than spacing ticks evenly?

## Future work

- README GIF, recorded from a Linux cloud session.
