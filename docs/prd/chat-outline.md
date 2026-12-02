# PRD: Chat outline and jump to latest

| | |
|---|---|
| Status | In progress |
| Owner | Claude |
| Requested by | In-app comment, 2026-12-01 |
| Last updated | 2026-12-01 |

## Problem

> It would be good to have a little sidebar on the left of this view for a thread to see the table of contents on the left so you can view different parts of the chat, and then an arrow at the bottom to go down to the most recent message.

Long chats (project threads especially) run to many screens of replies and tool calls. Finding an earlier request means scrolling and reading, and once you've scrolled up the only way back is to scroll down again.

## Goals

- See the shape of a chat at a glance and jump to any of your messages.
- Get back to the latest message in one click.

## Non-goals

- Headings from Claude's replies in the outline. Your messages are the natural chapters; reply headings would make the list long and noisy.
- A setting to turn the outline off. It only appears when there's room and more than one message.

## User experience

- **Outline.** A 208 px column on the left of the chat, headed "In this chat", lists each message you sent by its first line (cut at 80 characters). Button prompts show the button's name (Review code, Create PR…), Choo Choo's updates to an orchestrator show "Automatic update", and a message with only images shows "Image". Clicking a line scrolls that message to the top. The line for the message you're reading is marked with an accent bar; at the bottom of the chat that's the latest one.
  - Shown only when the chat pane is at least 64rem wide (a container query, so a split pane hides it on its own) and the chat has two or more messages.
  - Messages folded behind a `/clear` divider join the outline when Show earlier messages is open.
- **Jump to latest.** When you've scrolled more than 80 px up from the bottom, a round down-arrow button floats at the bottom of the chat. Clicking it goes to the end and the chat follows new output again. Switching chats starts at the bottom with the arrow hidden.

## Requirements

1. The outline lists messages the person sent, in order, skipping unsent ones.
2. Clicking an outline line scrolls that message into view.
3. The outline hides in narrow panes and when there are fewer than two messages.
4. The jump arrow shows only while scrolled away from the bottom and scrolls to the latest message when clicked.

## Design

- `src/renderer/src/chatOutline.ts`: `chatOutline(items)` builds the entries; `buttonAction` (moved from `ChatView.tsx`) names button prompts.
- `src/renderer/src/components/ChatView.tsx`: the chat is wrapped in an `@container` flex row holding `ChatOutline` and the scroller. User messages carry `data-item-id` as scroll anchors. `ChatOutline` and `JumpToLatest` each listen to the scroller themselves (`useScrollFrame`, at most once a frame) and hold their own state, so scrolling never re-renders the transcript; `ChatView` still only updates its `stick` ref.

## Compliance, privacy and security

Renderer only. No data leaves the machine.

## Testing

`test/chatOutline.test.ts` covers labels and filtering. Manually in `npm run dev`: a long chat in a wide window, click outline lines, scroll up and use the arrow, split the pane to see the outline hide.

## Rollout

On for everyone; nothing to migrate.

## Open questions

- Should the outline be collapsible or resizable?

## Future work

- README GIF, recorded from a Linux cloud session.
