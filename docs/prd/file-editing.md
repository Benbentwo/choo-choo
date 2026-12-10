# PRD: Edit files in their tab

| | |
|---|---|
| Status | In review |
| Owner | Claude |
| Requested by | Ben, for a coworker (2026-12-10) |
| Last updated | 2026-12-10 |

## Problem

Files and diffs open in tabs, but read-only. To fix a typo the agent made, or to make a small change yourself, you leave the app for an editor, or ask the agent to do it. A coworker asked to click a diff in Changes, or find a file in All files, and start typing like in an IDE.

The hard part is that the agent edits the same worktree. A naive editor would overwrite the agent's change with stale text, or the agent's change would silently replace what you typed.

## Goals

- From a diff or any file tab, one click to edit the file in place.
- No Save step to remember: edits save on their own.
- Never lose either side's work when you and the agent touch the same file.

## Non-goals

- Editing inside the diff view itself (a merge-style editable diff). The diff stays read-only; Edit opens the file.
- Language servers, autocomplete, go to definition, multiple cursors beyond CodeMirror's defaults, formatting on save.
- Creating, renaming or deleting files from the app.

## User experience

- A diff's header has **Edit** (not for images or a file the diff deletes). It opens the file in a file tab, in the editor. A file tab (from All files, ⌘K, Artifacts or a chat link) has **Edit** in its header too.
- The editor is CodeMirror with line numbers, the app's syntax colors, bracket matching, undo, Tab to indent and ⌘F to find and replace.
- Edits save 0.7 s after typing stops (Settings › General › **Auto save**, on by default; off saves only on ⌘S, Done or leaving the tab). ⌘S saves at once. Leaving the tab saves too. The header shows Edited, Saving…, Saved or Not saved.
- **Done** saves and goes back to reading the file.
- While the editor is open it looks at the file on disk every 1.5 s. If the file changed (the agent, a terminal, another editor):
  - with no unsaved edits, the editor takes the new text quietly;
  - with unsaved edits, it stops saving and shows a bar: *This file changed on disk while you were editing it, likely by the agent.* **Use the disk version** or **Keep mine** (which saves over it). A deleted file offers **Save mine again**.
- Editing is not remembered across restarts: files reopen read-only.

## Requirements

1. A save only writes when the file on disk is exactly the text the editor last read or saved; otherwise nothing is written and the disk's text comes back.
2. Writes stay inside the worktree, also through symlinks, and files over 1 MB stay read-only.
3. Auto save, ⌘S and leaving the tab all save; nothing typed is dropped by switching tabs.
4. An agent edit to an open file shows in the editor without a reload, and never overwrites unsaved edits without asking.
5. Diffs and the Changes list update after a save as they do after an agent edit.

## Design

- Main: `ws:writeFile(workspaceId, path, content, expected)` → `saveFile()` in `src/main/fileSave.ts`, returning `FileSaveResult` (`ok`, `changed` with the disk's content, or `error`). The check compares content, not mtimes, so coarse timestamps can't hide a change.
- Renderer: `FileEditor` (`src/renderer/src/components/FileEditor.tsx`) holds `base`, the disk text as of the last read or save. `onDiskChange()` in `src/renderer/src/fileEdit.ts` decides reload vs conflict. Languages come from `languageFor()` in `syntax.ts` (the same language data the diffs use); colors come from the shared `syn-*` classes.
- Which file tabs are editing lives in the renderer store (`editingFiles`, `setEditing`, `editFile`), not in the saved layout.
- New dependency: `@codemirror/search`.
- `Settings.autoSave` (on unless false).

## Compliance, privacy and security

- No Claude access, sign-in or network use. Files are only written inside the workspace's worktree (requirement 2).

## Testing

- `test/fileEdit.test.ts`: the write check (unchanged, changed, deleted, outside the worktree, through a symlink) and the reload vs conflict decision.
- README GIF scene `file-editing` in `scripts/demo/record.cjs` edits a file from its diff and has the stand-in agent edit the same file while it's open.

## Rollout

On for everyone; nothing to migrate.

## Open questions

- None yet.

## Future work

- Edit inside the diff (CodeMirror merge view) so the changed lines stay marked while typing.
- Tell the agent which files you edited by hand at its next turn.
- Watch files with fs events instead of polling.
