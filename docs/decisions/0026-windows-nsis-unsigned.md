# 0026: Windows ships an NSIS installer, unsigned until Azure Artifact Signing

| | |
|---|---|
| Status | Accepted |
| Date | 2026-11-30 |
| Decided by | Ben |

## Context

Windows is the third platform. An unsigned installer runs, but SmartScreen warns before it starts. A code-signing certificate for Windows now means a cloud signing service: Azure Artifact Signing (formerly Trusted Signing) costs about $10 a month and electron-builder supports it (`win.azureSignOptions`). It needs an Azure account, an identity check and three secrets, which only the maintainer can set up.

## Decision

- Publish a per-user, one-click NSIS installer for x64, `ChooChoo-Setup-<version>-x64.exe`, on the same GitHub releases and the same Stable and Beta channels as macOS and Linux (`latest.yml`, `beta.yml`).
- Ship it unsigned and call it a preview until signing is set up. The README says to click More info › Run anyway.
- Sign with Azure Artifact Signing once `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` exist.
- Repo scripts run through Git Bash, because they are written for bash and Claude Code needs Git for Windows anyway. The terminal tab is PowerShell.
- Windows and Linux draw their own title bar (`titleBarOverlay` in the theme's colors) and show `Ctrl+…` shortcuts.

## Consequences

- Unsigned builds update themselves (electron-updater only checks a publisher when the running app is signed), so the move to signed builds needs no reinstall.
- The first signed release may still warn until SmartScreen has seen enough downloads.
- A release now waits for three builds; a Windows failure leaves a stable release as a draft and deletes a beta draft, as a Linux failure does.
- MSIX, the Microsoft Store, winget and Windows on Arm are not covered.
- Nobody can try Windows from a Mac or a cloud container, so CI drives the packaged app end to end on `windows-latest` (`scripts/smoke/run.cjs`).
