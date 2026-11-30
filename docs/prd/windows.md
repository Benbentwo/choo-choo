# Windows builds

| | |
|---|---|
| Status | In progress on the `windows-port` branch |
| Owner | Claude (project thread "Add Windows builds") |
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

## Rollout

1. Windows CI. 2. The app runs on Windows (requirements 3 to 10). 3. Unsigned preview installers on releases and betas. 4. Signed. 5. winget and Arm.

## Compliance, privacy and security

Agents use the SDK's own `claude-agent-sdk-win32-x64` binary, unmodified, with the person's own sign-in ([decision 0001](../decisions/0001-official-claude-access-only.md)).
