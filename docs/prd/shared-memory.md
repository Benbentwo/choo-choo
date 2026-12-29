# PRD: Shared memory for every agent (experimental)

| | |
|---|---|
| Status | In progress (prototype, behind an Experimental switch) |
| Owner | Ben |
| Requested by | Ben, 2026-12-19 |
| Last updated | 2026-12-19 |

## Problem

Choo Choo keeps a memory file per repo or project (`~/choo-choo/memory/`), but only the orchestrator chat and AI review drafts read it. Workspace chats, on Claude or on the newer Codex and Gemini providers, start without what the project already decided, and nothing they learn makes it back.

> would memories be shared between model providers? e.g. gemini and claude and gpt all share same memory understandings?

> make sure it can use existing memories from claude from choo choo

## Goals

- Every workspace chat, on any model, starts with its project's memory.
- Any of them can add to it, and the others see the change on their next turn.
- What Claude's orchestrator saved before this existed is used as is: same files, no migration.

## Non-goals

- Claude Code's own auto-memory or `CLAUDE.md`, Codex's `AGENTS.md`, Gemini's `GEMINI.md`: untouched.
- A memory editor or merge of concurrent edits beyond "read again before you edit".

## User experience

Settings › Projects › **Shared memory for every agent (experimental)**, off by default. Once on, nothing else changes on screen: the agent simply knows the project's memory and says when it saves to it (it edits a file, which shows as a tool call).

## Requirements

1. `Settings.experimentalSharedMemory` (missing = off) gates everything.
2. The memory is the one the AI review uses (`reviewScope`): the project's when the workspace belongs to one, else the repo's orchestrator memory.
3. A new session gets a `<project-memory>` block before the message, with how to save; a live session gets it again only when the file changed (hash, as usage savings does for the orchestrator).
4. The memory folder is added to the turn's additional directories (`--add-dir` for Codex, `--include-directories` for Gemini, `additionalDirectories` for Claude) so the agent can edit the file. It is not saved on the chat.
5. Orchestrator chats are unchanged. With the switch off, every turn is unchanged; a test checks this.

## Design

- `src/shared/sharedMemory.ts`: the switch, the block (built on `memoryTurnPrefix` from `usageSavings.ts`), save instructions, and `hasLiveSession`, which now also knows Codex and Gemini sessions.
- `src/main/agent.ts` `send`: `sharedMemoryForTurn` reads the scope's memory, prefixes the prompt and adds the folder; the existing reset of `chat.memoryHash` uses `hasLiveSession` (same answer as before for Claude).
- Saving is by file edit, which all three CLIs can do, rather than a tool only Claude has. The orchestrator already notices out-of-band edits by hash.
- Decision record: [0032](../decisions/0032-shared-memory-is-the-orchestrator-file.md).

## Compliance, privacy and security

No new data leaves the machine beyond the memory text now sent to the chosen provider as part of the prompt. The save instructions say never to store secrets.

## Testing

`test/shared-memory.test.ts`: switch off leaves a Codex turn's prompt and folders exactly as typed; switch on gives a Codex chat the memory Claude saved, once per session, with the folder writable; the live-session rule is unchanged for Claude.

## Rollout

Off by default. No migration. Not merged until tried with `npm run dev`.

## Open questions

- Should the block also go to the Claude chats of projects that already have memory in `CLAUDE.md`, or would that duplicate?
- A small MCP save tool if file edits prove too loose.
