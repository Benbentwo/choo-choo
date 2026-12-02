# Windows builds

| | |
|---|---|
| Status | Built on the `windows-port` branch (PR #171): unsigned preview installers; signing, winget and Arm to do |
| Owner | Claude (project threads "Add Windows builds", "Finish the Windows port") |
| Decision | [0026](../decisions/0026-windows-nsis-unsigned.md) |
| Requested by | Ben, 2026-11-21 |
| Last updated | 2026-11-30 |

## Problem

Choo Choo ships for macOS and Linux. People on Windows can't run it. Windows needs more work than Linux did: different shells, no `ps`, a different title bar, and installers that warn without code signing.

## Goals

- Windows 11 x64 users install Choo Choo from the same GitHub release as macOS and Linux, and it updates itself on the Stable and Beta channels.
- Agents, terminals, Stop, share links and notifications work the same as on macOS.

## Non-goals

- MSIX or Microsoft Store builds (electron-updater can't update MSIX).
- Windows on Arm and winget, for now (follow-ups).

## Already in place (from Linux, PR #156)

- `scripts/install-claude-binaries.cjs` and `build/afterPack.cjs` choose the Claude binary per platform.
- Single-instance lock and `choo-choo://` links from argv and `second-instance`.
- `window.api.platform` in preload; Conductor import is macOS only.
- Release and Beta build each platform into one draft, and a final `publish` job waits for all of them.

## Requirements

1. CI: a `windows-latest` job runs typecheck, tests and build, packages `--win dir`, checks the bundled `claude.exe --version` and smoke-launches the app.
2. Packaging: a per-user, one-click NSIS installer, x64, `ChooChoo-Setup-${version}-x64.exe`, plus `latest.yml` and `beta.yml` for the updater. The `win32` Claude binary goes through `install-claude-binaries.cjs win` and `afterPack`.
3. Shells: the terminal tab uses `pwsh` (or Windows PowerShell). Repo scripts (setup, run, archive) run through Git Bash. `claude` handoffs (phone, cloud, desktop) spawn the exe with an argument list instead of POSIX quoting. npm `.cmd` shims (`codex`, `claude`) are resolved before spawning.
4. Stop: `killTree` and `killLeftovers` use `taskkill /T /F /PID` on Windows.
5. Title bar: `titleBarStyle: 'hidden'` with a theme-colored `titleBarOverlay`; the renderer moves the window-button gap to the right.
6. Keyboard: a shared `mod(e)` helper (Ctrl outside macOS) and a `keyLabel()` that shows `Ctrl+…` (shared with Linux).
7. Notifications: `app.setAppUserModelId('dev.benbentwo.choochoo')`.
8. Paths: `~` expansion and "is inside" checks are separator-aware and case-insensitive; add-on dev mode uses a junction; worktrees are created with `core.longpaths=true`.
9. MCP sign-in opens Windows Terminal (`wt.exe`) or PowerShell instead of AppleScript (shared with Linux).
10. First run: a setup card if Git for Windows or `gh` is missing, showing the `winget install` lines. Claude Code needs Git Bash on Windows.
11. Signing: unsigned "preview" builds first. Azure Artifact Signing (`win.azureSignOptions`) when the secrets `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` are set.

## Done

- Packaging: `win` and `nsis` sections in `electron-builder.yml`, `npm run dist:win`, `install-claude-binaries.cjs win`, and `build/afterPack.cjs` keeps `claude-agent-sdk-win32-x64/claude.exe`.
- Shells (`src/main/shell.ts`): the terminal tab is `pwsh.exe` or `powershell.exe`; setup, run and archive scripts go through Git Bash with `-lc` and `CHERE_INVOKING=1`, so they start in the workspace; `claude` handoffs (phone, cloud, desktop, teleport) start from an argument list.
- npm shims: `codex.cmd` and a `claude.cmd` from `npm i -g` are found on PATH and run through cmd.exe with escaped arguments (`spawnPlan`). The Agent SDK can't start through cmd.exe, so for agents a `claude.cmd` is swapped for what it runs (`sdkPath` in `src/main/claudeBinary.ts`), or for the bundled binary.
- Stop: `killTree` runs `taskkill /T /F /PID`; `listProcesses` reads `Get-CimInstance Win32_Process` through PowerShell, so leftovers are found too.
- No console windows: every `git` and `gh` call goes through `src/main/exec.ts`, which sets `windowsHide`.
- Title bar: Windows and Linux use `titleBarStyle: 'hidden'` with a `titleBarOverlay` in the theme's colors, updated when the theme changes. `TitleBarSpacer` keeps title-bar rows clear of the window buttons, and the macOS window-button gaps are macOS only.
- Keyboard: `mod(e)` and `keyLabel()` in `src/renderer/src/keys.ts`; every shortcut label reads `Ctrl+…` off macOS.
- Single instance and `choo-choo://` links from argv, as on Linux. `app.setAppUserModelId` for notifications.
- Paths: `isInside` and `expandHome` (`src/main/paths.ts`) are case-insensitive and accept either slash on Windows; add-on dev mode links with a junction; git runs with `core.longpaths=true`; chat links to `C:\…` files map to GitHub.
- MCP sign-in opens Windows Terminal, or PowerShell when it isn't installed. Linux opens `x-terminal-emulator`.
- First run: Home shows a card naming what's missing of Git for Windows and the GitHub CLI, with the `winget install` lines. Agents get `CLAUDE_CODE_GIT_BASH_PATH` when Git Bash isn't on PATH.
- Fonts: the mono stacks fall back to Cascadia Mono and Consolas.
- Updates: the installed app updates itself from `latest.yml` or `beta.yml`. The codesign and Homebrew checks stay macOS only.
- Workflows: `ci.yml` has a `windows` job (typecheck, tests, package, bundled `claude.exe --version`, end-to-end run). `release.yml`, `beta.yml` and `preview.yml` build the installer; `publish` waits for macOS, Linux and Windows.

## How it is checked

Nobody on the project has a Windows machine at hand, and cloud sessions are Linux, so CI is the check:

- `test/windows.test.ts` runs only on Windows: the real PowerShell process list, `taskkill` on a process tree, Git Bash running a script in the workspace folder, the terminal shell, and arguments with spaces, quotes and `&` passing through a real `.cmd` shim unchanged.
- `scripts/smoke/run.cjs` drives the packaged app with Playwright: the window opens, a workspace is created in a git worktree, its setup script runs, the terminal tab answers, an agent turn replies (the stand-in Claude from `scripts/demo/bin`, installed as an npm `claude.cmd`), and a force stop ends the agent's process tree. Linux runs it too.

## Not done yet

- Signing (requirement 11). It needs an Azure Artifact Signing account and the three secrets; steps are in [releasing.md](../releasing.md#windows).
- A hands-on pass on a real Windows 11 machine: the installer and SmartScreen prompt, the title bar's look, notifications, `choo-choo://` links from a browser, self-update from one release to the next, and a signed-in Claude agent.
- The app menu: Windows has no menu bar with a hidden title bar, so menu-only commands (Help › Comment on Choo Choo, Edit › Copy for Slack) are reached by their shortcuts only.
- README GIFs are recorded on Linux and show no Windows-specific screens.
- winget and Windows on Arm.

## Rollout

1. Windows CI (done). 2. The app runs on Windows (done, checked in CI). 3. Unsigned preview installers on releases and betas (done; they start with the first release after this merges). 4. Signed. 5. winget and Arm.

## Compliance, privacy and security

Agents use the SDK's own `claude-agent-sdk-win32-x64` binary, unmodified, with the person's own sign-in ([decision 0001](../decisions/0001-official-claude-access-only.md)).
