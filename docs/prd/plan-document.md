# PRD: Plan document

| | |
|---|---|
| Status | Shipped |
| Owner | Claude |
| Requested by | Ben, 2026-11-24 ("we should have better plan support") |
| Last updated | 2026-12-07 |

## Problem

In plan mode, Claude Code has the agent write its plan to a file under `~/.claude/plans/` and then call ExitPlanMode, which reads the plan back from that file. Choo Choo only showed the plan once, as a card at the end, so there was nothing to watch while the plan was being written. The person couldn't edit the plan except by asking for changes in chat, and each revision replaced the last one with no way to see what changed.

Project threads (the orchestrator) had a worse problem: they ran with Write turned off, so the agent couldn't save its plan file. The agent pasted the plan into the chat instead ("I couldn't save the plan file because the Write tool is turned off in this session, so the plan is below instead"), ExitPlanMode arrived with no plan, and the card came up empty with no Review plan button.

## Goals

- Plan mode works in project threads: the agent saves its plan file and the card shows the plan.
- A plan card that arrives with no plan still shows the plan the agent wrote in the chat, and Review plan works on it.
- The plan opens as a document beside the chat. It updates while Claude writes it, the person can edit it, and they can compare each version Claude presented.
- Edits the person makes reach Claude when they approve.
- The person can comment on individual sections of the plan and send the comments to Claude in one message.

## Non-goals

- Turning a plan into a Plan board task graph. That is a possible follow-up (see Future work).
- Plans for Codex chats, which have no plan file.

## User experience

1. With plan mode on, the composer shows **Plan doc** next to **Plan**. It opens the chat's plan as a tab in the workspace, which can be split beside the chat like any file.
2. While Claude writes or edits the plan file, the document re-reads it after each write and shows "Claude is writing…". Before the first write it says "The plan shows here as Claude writes it."
3. The plan card has **Open as document** on the latest plan.
4. **Edit** turns the document into a Markdown editor (the same live-formatting editor as the message box). **Save** (⌘S) writes the plan file. Editing is off while Claude is working, and starting a turn leaves edit mode.
5. After an edit the header says "Edited since Claude presented it". **Approve and build** then tells Claude the plan was edited and to re-read the file first. Review plan reads the file as it is now.
6. In **Plan**, hovering a section (a heading, paragraph, list item, table or code block) shows **+ Comment** in its gutter. Click it to comment on that section, shift-click another to take in the sections between. ⌘↵ adds the comment under the section; Esc cancels. Comments can be deleted before sending.
7. With comments added, the header shows **Send N comments to Claude** (disabled while Claude is working). It sends one message quoting each section with its comment and asking Claude to revise the plan file and present it again, then clears the comments.
8. **Changes** compares versions: each plan card is a version, and "Your edits" compares the latest card with the file. Added, changed and removed blocks are drawn as in the Markdown diff.

## Requirements

1. Project threads may write and edit Markdown files inside the plans folder (`$CLAUDE_CONFIG_DIR/plans`, by default `~/.claude/plans`) and nothing else, in the chat and in subagents, whatever the chat's permission setting. Paths that leave the folder through `..` or a symlink are refused.
2. A plan card with no `plan` shows what the agent wrote since the person's last message (or since the previous plan card).
3. Review plan reviews the text the card shows, or the plan file as it is now for the latest card.
4. The renderer never passes a path. Main finds the chat's plan file from its tool calls (the last plan-file Write or Edit, or ExitPlanMode's `planFilePath`) and only reads or writes that file.
5. Saving is refused while the chat is running.
6. Approve sends the "re-read the file" message only when the file differs from the latest card.
7. Unsent plan comments last while the app runs, across moving, splitting or closing the tab. A comment finds its section by the section's text; when Claude or the person changes that section, the comment moves above the plan with "The section this was on has changed" and a snippet of the old text, so none is dropped silently.
8. Sending comments is refused while the chat is running. Long sections are quoted up to 12 lines.

## Design

- [src/main/plans.ts](../../src/main/plans.ts): `plansDir()`, `isPlanFile()` (containment plus realpath check), `planFilesOnlyHook()` (a PreToolUse hook that denies Edit, MultiEdit, Write and NotebookEdit outside the plans folder, and denies when it can't tell; it doesn't set `onFailure: 'block'`, which an older installed Claude Code would refuse at startup), and `planFileOf(items)`.
- [src/main/orchestrator.ts](../../src/main/orchestrator.ts) `queryOptions()`: `hooks: planFilesOnlyHook()` replaces `disallowedTools: ['Edit', 'MultiEdit', 'Write', 'NotebookEdit']`. It's a hook because project threads usually skip permission prompts, which skips `canUseTool`, and hooks also run in subagents.
- [src/shared/plans.ts](../../src/shared/plans.ts): `planTextOf()`, `planVersions()`, `lineDiffRows()` (whole-file line diff fed to `previewBlocks`), `planCommentsMessage()` and `approveMessage()`.
- IPC: `plan:read` → `Api.readPlan(chatId)` returns `{ file, text, edited }`; `plan:write` → `Api.writePlan(chatId, text)`. The handlers live in `agent.ts` (`readPlan`, `writePlan`, `currentPlanText`).
- UI: a `plan` doc kind in [src/shared/layout.ts](../../src/shared/layout.ts) (`path` is the chat id), drawn by [PlanView.tsx](../../src/renderer/src/components/PlanView.tsx). It re-reads the file when a Write, Edit or ExitPlanMode call finishes or the chat's status changes, not on every streamed token. Plan mode draws the plan through `MarkdownDiff` with every block unchanged (`planBlocks()`), passing `onPick` so each block gets the comment gutter used in the diff view. Changes passes no `onPick`, so versions take no comments. Unsent comments sit in a module-level map keyed by chat id.

## Compliance, privacy and security

- No change to Claude access: still the official Agent SDK and Claude Code binary with the user's own sign-in ([0001](../decisions/0001-official-claude-access-only.md)).
- Project threads gain write access to one folder only, enforced in main by a hook Claude can't turn off. Every other file edit is still denied.
- Plan files stay on the machine. Nothing new leaves it.

## Testing

`test/plans.test.ts` covers containment (`..`, symlinks, non-Markdown), the hook's decisions for each edit tool, finding the plan file, the card fallback, versions, the line diff, the comments message and the approve message. Manual check in `npm run dev`: a project thread in plan mode saves its plan file, the card shows the plan and Review plan runs, after Approve a Write to a repo file is still denied, and Plan doc updates live, saves edits, shows Changes, and sends section comments that Claude answers with a revised plan.

## Rollout

On for everyone, with no setting. Old chats need no migration. Their empty plan cards now show the plan text from the chat.

README GIF: `plan-document`, recorded from the real app by `scripts/demo/record.cjs` (plan mode, Plan doc split beside the chat, the plan file filling in, an edit saved, Changes, Approve and build).

## Open questions

- A `plansDirectory` setting moves plan files. Project threads deny writes there for now. Should the hook read that setting?

## Future work

- **Send to Plan board**: a button on the plan card that turns a large plan into `.choo-choo/plans/<name>.plan.md` through the orchestrator's `plan_write` tool.
