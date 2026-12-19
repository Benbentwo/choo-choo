# 0032: Shared memory reuses the orchestrator's memory file and saves by file edit

| | |
|---|---|
| Status | Proposed |
| Date | 2026-12-19 |
| Decided by | Ben |

## Context

Workspace chats now run on Claude, Codex or Gemini. Only the Claude orchestrator read and wrote project memory, through an `update_memory` tool that the other CLIs don't have. Existing memory files written by Claude had to keep working.

## Decision

- Every workspace chat uses the same file the orchestrator and AI review already use (`~/choo-choo/memory/<repo>.md` or `groups/<project>.md`). No second store, no migration.
- The memory goes in the turn's message (new session, or when it changed), not the system prompt, so a save doesn't rebuild other chats' prompt caches.
- Agents save by editing the file with their own tools; the folder is added for that turn. No provider-specific tool.
- Behind an off-by-default Experimental switch.

## Consequences

- Codex and Gemini get everything Claude saved from their first turn, and their saves reach Claude.
- Concurrent edits rely on "read again before editing"; the orchestrator already detects outside changes by hash.
- Agents can write anything in that folder while the switch is on.

## Alternatives considered

- **An MCP `save_memory` tool for all three**: tidier writes, but needs per-CLI MCP config; can come later.
- **Write memory into AGENTS.md / GEMINI.md / CLAUDE.md**: touches the repo and diverges per provider.
