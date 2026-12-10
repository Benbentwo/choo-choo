# PRD: Run in terminal

| | |
|---|---|
| Status | In review |
| Owner | Choo Choo maintainers |
| Requested by | Ben, 2026-12-10 |
| Last updated | 2026-12-10 |

## Problem

> Choo Choo should be aware and you should be able to send terminal commands to your terminal. The terminal needs to be smart enough to know about what is a Claude comment in a terminal command. We can send the output back to the workspace if it's a command written by Claude. Meaning if the workspace says "Run this command," and you click run, then it should run it in your terminal and the output should be sent back to Claude.

When Claude asks the person to run something (a dev server, a login, a command that needs their shell), today they copy it, switch to the terminal, paste it, run it, then copy the output back into the chat. Claude never learns the exit code unless the person types it.

## Goals

- One click runs a command Claude suggested in that workspace's own terminal, in the worktree, in the person's real shell.
- Claude gets that command's output and exit status back in the chat without copy and paste.
- The terminal shows clearly which commands came from Claude.
- What the person types in the terminal themselves stays private.

## Non-goals

- Running anything automatically. Claude can already run commands through its own Bash tool. This is for commands the person chooses to run in their terminal, and the click is their approval.
- Capturing or forwarding the person's own terminal commands, even on request.
- Script tabs (Setup, Run), cloud, phone and desktop handoff terminals.
- Commands inside tool output, plans, review drafts, check-ins and diffs. Only Claude's own chat messages get Run.

## User experience

1. In a workspace chat, a code block in Claude's message that holds a shell command shows **Run** next to Copy. A shell command is a block tagged `bash`, `sh`, `zsh`, `shell`, `console` (and a few more), or an untagged block whose first line starts with a `$ ` prompt or a well-known program (`npm`, `git`, `./script.sh`, …). `$ ` prompts are left out of what runs. In `console` blocks, which mix prompts and sample output, only the prompted lines (and their `\` continuations) run.
2. Clicking Run opens the terminal panel on the workspace's terminal tab: the one open, or the first. If a program is already running there (a dev server the person started, or another Claude command), it opens a new terminal tab instead, so the command never gets typed into another program. If the workspace has no terminal yet, one starts.
3. The terminal shows a short source line, then a **Claude** label with the command, then the command's output, all in the person's shell. `cd` and `export` stay in effect afterwards.
4. Under the code block: a spinner and "Running in the terminal…", then "Exit 0 · output sent to Claude" (red when the exit code isn't 0). Run turns into **Run again**, and running a command again is allowed.
5. When the command finishes, the chat gets a message from the person: "I ran `npm test` in the terminal (exit 1):" and the output in a code block. A multi-line command is shown in its own block. If Claude is mid-turn, the message is queued and sent when the turn ends, like any queued message.
6. Commands that don't end (a dev server, `tail -f`):
   - **Send output so far** under the block stops waiting and sends what's there, marked "still running". The command keeps running in the terminal, and its later output stays local.
   - **Ctrl-C** in the terminal ends the capture and sends the output up to that point, marked "stopped with Ctrl-C". If the program handles Ctrl-C and exits within 1.5 seconds, its real exit code is used.
7. If the terminal tab is closed or the shell exits mid-run, what was captured is sent, marked "the terminal closed before it finished".

## Requirements

1. Run appears only on command blocks in Claude's own messages in workspace chats. It does not appear in orchestrator chats or anywhere else that renders Markdown.
2. Nothing runs without a click.
3. A run goes to a terminal tab of the chat's own workspace, never to a script tab or another workspace's terminal. Main checks both.
4. Only output between the run's own start and end markers is captured. The person's own typing and output, before, between and after runs, is never read or sent.
5. Output is sent with ANSI codes removed, `\r` redraws (progress bars) collapsed to their last state, and long output cut to its first 60 and last 120 lines (and about 12,000 characters), with a note saying how much was cut. While a run is going, at most 64 KB of head and 192 KB of rolling tail are kept in memory.
6. One Claude capture per terminal at a time. A second Run goes to a new tab.
7. The result goes back to the chat the command came from. If Claude is mid-turn it is queued, not steered in.

## Design

- **Marking the command.** Main writes the command to a script in `$TMPDIR/choo-choo-runs/<nonce>.sh` (mode 600) and types ` . "$CHOO_CHOO_RUNS/<nonce>.sh"` into the pty. `CHOO_CHOO_RUNS` is set in every workspace terminal's env. The script:
  1. prints the Claude label and the command (dimmed);
  2. prints an OSC marker, `ESC ] 7770 ; choo ; start ; <nonce> BEL`;
  3. runs the command in the current shell;
  4. prints `ESC ] 7770 ; choo ; end ; <nonce> ; $? BEL`.

  The escape bytes come only from `printf` at run time, so the shell's echo of the typed line can't fake a marker. xterm ignores unknown OSC sequences, so the markers never show. fish gets `source` and `$status`. PowerShell (Windows) gets `Invoke-Expression (Get-Content -Raw …)`, so script execution policy doesn't apply, and `$LASTEXITCODE`/`$?`. See `wrapCommand` in [`src/shared/runInTerminal.ts`](../../src/shared/runInTerminal.ts).
- **Reading it back.** [`src/main/pty.ts`](../../src/main/pty.ts) passes every terminal's output and close to a tap. [`src/main/terminalRun.ts`](../../src/main/terminalRun.ts) keeps one active run per terminal. Its `CaptureParser` finds that run's markers across chunk boundaries, and `HeadTail` bounds the buffer. Ctrl-C is seen on `pty:write` (a `\x03` while capturing) and starts the 1.5 s grace timer. With no end marker (Ctrl-C, closed, detached), the shell's prompt is dropped from the end of the capture: that's the terminal's last line from just before the run was typed.
- **Busy terminals.** `pty.hasForegroundProgram` compares node-pty's foreground process name with the shell's. Windows always reports not busy.
- **Sending.** `resultMessage` builds the text, and main sends it through `sendFromPerson(chat, text, [], 'queue')`, the path a typed message takes (queues mid-turn, waits when out of usage, reopens a resolved thread).
- **IPC** (`Api`): `terminalRun`, `terminalBusy`, `terminalRunDetach`, `terminalRuns`, and the `onTerminalRun` event carrying a `TerminalRun` (id, terminal, chat and message, command, status, exit code, times, sent).
- **Renderer.** `RunContext` (in `CodeBlock.tsx`) is provided only by `AssistantText` in `ChatView.tsx`. `CodeBlock` reads the block's language and text from the hast node and calls `detectCommand`. `terminalForRun` in `BottomPanel.tsx` picks or creates the tab and opens the panel. `terminalRuns.ts` holds run status for the blocks.

## Compliance, privacy and security

- No Claude access changes. The result is an ordinary user message in the existing Agent SDK session ([decision 0001](../decisions/0001-official-claude-access-only.md)).
- Data leaving the machine: the output of a command the person chose to run goes to Claude, the same as if they had pasted it. It can contain secrets (a command that prints a token), and clicking Run is consent to send it. What the person types in the terminal is never captured.
- Run scripts are written with mode 600 to a per-user temp folder, deleted when the run ends, and the folder is cleared at startup.
- The typed line contains only a hex nonce, never the command. The command runs from the file, so quoting in the command can't break out of the wrapper.

## Testing

- `test/runInTerminal.test.ts`: command detection (tags, prompts, console output, heredocs, untagged), the wrapper for each shell, a real POSIX shell run (markers, exit status, `cd` persists; skipped on Windows), marker parsing across split chunks and foreign nonces, ANSI stripping, `\r` and backspace handling, truncation, trailing-prompt removal, the result message.
- `test/terminalRun.test.ts`: capture and send, typed-by-hand never sent, Ctrl-C with and without an exit code, detach, terminal closed, one capture per terminal.
- Manual check in the built app, with the stand-in Claude and an isolated data folder: Run on a multi-line block (exit 1, output in chat, Claude's reply), a command typed by hand (not sent), Ctrl-C on a ticking loop, Send output so far.

## Rollout

On for everyone, with no setting. Nothing is saved, so there's no migration. Run status lives in memory for the session.

## Open questions

- PowerShell on Windows is untested by hand (no Windows machine). The wrapper is unit tested and the Windows CI job runs the tests.
- Should a Run go to the Setup/Run script tabs when the command matches the repo's run script? Not for now.

## Future work

- README GIF and What's new highlight. The README GIF must be recorded from the real app in a Linux container, where node-pty isn't built for Electron today, so the terminal panel can't be filmed there yet.
- Let Claude ask to run a command through a tool that renders a Run card, instead of relying on code block detection.
