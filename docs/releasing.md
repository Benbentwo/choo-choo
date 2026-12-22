# Releasing

For maintainers. Users only need the install steps in the [README](../README.md#install).

## Stable releases

[Release Drafter](../.github/release-drafter.yml) keeps a draft release up to date as PRs merge, with notes grouped by label (`feature`, `bug`, `docs`, `chore`...) and the next version picked from them: `breaking` bumps major, `feature` or `enhancement` bumps minor, anything else bumps patch. PRs get area labels from the files they touch ([labeler.yml](../.github/labeler.yml)), and the label set lives in [labels.yml](../.github/labels.yml).

To ship, open **Actions > Release > Run workflow** (optionally type a version). It builds the app for Apple silicon and Intel, signs and notarizes it, attaches the `.dmg`, `.zip` and update files to the draft, and publishes it. Publishing the draft by hand on the Releases page works too; the workflow then attaches the files. The app's version comes from the release tag. Check **Test build only** to sign, notarize and check a build without touching any release.

## Betas

Every merge to `main` ships a beta: the [Beta workflow](../.github/workflows/beta.yml) builds, signs and notarizes the app and publishes it as a prerelease named after the draft's next version, like `v0.2.0-beta.57`. People on Settings > Updates > Update channel > **Beta** update to these; everyone else stays on **Stable**. Prereleases are never marked Latest, so the Homebrew cask and the download link skip them. Docs-only merges don't build, a newer merge cancels an older build, and only the 10 newest betas are kept. See [decision 0015](decisions/0015-beta-channel-uses-prereleases.md).

When GitHub has no free Mac runner, the job is cancelled after about 15 minutes. [Retry runner shortages](../.github/workflows/runner-retry.yml) re-runs such Beta and CI runs on its own (up to 6 attempts, only for the newest commit), and re-runs alternate between Apple silicon and Intel runners. A re-run beta gets a version like `v0.5.1-beta.154.2`. To push one along by hand, use **Re-run failed jobs** on the run. See [decision 0030](decisions/0030-retry-mac-runner-shortages.md).

Unsigned test copies of every push to `main` are also on the [Preview build](../.github/workflows/preview.yml) runs, as the `choo-choo-apple-silicon` and `choo-choo-intel` artifacts.

## Linux

Linux builds are unsigned x64 `ChooChoo-<version>-x86_64.AppImage` and `choo-choo_<version>_amd64.deb` files, plus `latest-linux.yml`. Build locally with `npm run dist:linux`. The Release and Beta workflows build them on Ubuntu after the Mac job, upload them to the same draft, and publish only when both platforms are in; a Linux failure leaves a stable release as a draft and deletes a beta draft. Homebrew stays Mac only. See [the Linux PRD](prd/linux.md).

## Windows

Windows builds are an unsigned x64 `ChooChoo-Setup-<version>-x64.exe` (NSIS, per-user, one click), its `.blockmap`, and `latest.yml` (`beta.yml` on betas). Build locally on Windows with `npm run dist:win`. The Release and Beta workflows build it on `windows-latest` after the Mac job and upload it to the same draft; `publish` waits for all three platforms, and a Windows failure leaves a stable release as a draft and deletes a beta draft. The Preview build keeps a `choo-choo-windows` artifact. See [the Windows PRD](prd/windows.md) and [decision 0026](decisions/0026-windows-nsis-unsigned.md).

Unsigned installers make SmartScreen warn (More info › Run anyway). To sign with Azure Artifact Signing:

1. In Azure, create an Artifact Signing account, finish the identity check, and add a certificate profile.
2. Register an app in Microsoft Entra ID, give it the "Artifact Signing Certificate Profile Signer" role on the account, and create a client secret.
3. Add the repo secrets `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET`.
4. Add `win.azureSignOptions` to `electron-builder.yml` (`publisherName`, `endpoint`, `codeSigningAccountName`, `certificateProfileName`), pass the three secrets as environment variables to the `windows` jobs in `release.yml` and `beta.yml`, and check a build with Release > **Test build only**.



The cask lives in [Benbentwo/homebrew-tap](https://github.com/Benbentwo/homebrew-tap). Each stable release updates it through the [Homebrew cask workflow](../.github/workflows/homebrew.yml), which writes the cask with `scripts/homebrew-cask.sh`. Run that workflow by hand to point the cask at an existing release. Betas never go in the cask; beta testers install the stable cask and switch channel in Settings.

## Secrets

| Secret | Used for |
|---|---|
| `CSC_LINK`, `CSC_KEY_PASSWORD` | Developer ID certificate for signing |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Notarization |
| `HOMEBREW_TAP_TOKEN` | Fine-grained token with Contents read and write on `Benbentwo/homebrew-tap` only, for the cask update |

Without the signing secrets the workflows still build, but the app is unsigned and can't update itself on macOS, so it offers `brew upgrade` (when Homebrew installed it) or the release page instead. Beta builds need the signing secrets.

## Claude Code version

Agents run the newer of the Claude Code bundled with the Agent SDK (the SDK's `claudeCodeVersion`) and your installed `claude`, unless Settings > General > Claude Code pins one. Dependabot opens a PR whenever a new SDK is out, and the hourly Merge SDK bumps workflow (`sdk-automerge.yml`) merges it once its checks pass and starts a Beta build. Cut a release to ship it to Stable.
