# PRD: Update checks for Choo Choo and Claude Code

| | |
|---|---|
| Status | Shipped (PR #39); beta channel added; What's new and Restart when idle added; Auto-download toggle, dismissible update card and footer Update button added; Update available card dismissible too |
| Owner | Claude |
| Requested by | Ben, 2026-11-06 |
| Last updated | 2026-12-02 |

## Problem

Ben asked whether the app runs real Claude Code or the API, because "we'll want checks for when our app is updated, or when Claude Code has an update", and that the checks should be "in the settings to turn on or off".

On 2026-11-10, with signing working, Ben asked that "every PR we merge is an update to the application" for people who opt into a beta or bleeding-edge setting, while everyone else stays on manually published releases.

On 2026-11-13 Ben asked for two more things. When an update is ready, explain what's in it, for example with a button next to "Restart to update". And restarting shouldn't kill running work: either sessions survive a restart, or the restart waits until no session is in progress.

On 2026-11-25 Ben asked for an "auto-download new updates" setting, with restarting still up to the person. The "time to restart" card should be dismissible too. Once it's dismissed, a small Update button should sit left of the Settings gear in the sidebar footer, next to "Choo Choo" and the version.

On 2026-12-02 Ben asked that the "Update available" card (an update not yet downloaded) be dismissible as well.

On 2026-12-21 a new model (Opus 5.6) came out and the bundled Claude Code didn't know it yet, because SDK bumps waited days for a hand merge. Ben asked for new models to work automatically from then on.

Agents run the real Claude Code binary. By default it's the newer of the copy bundled with the Agent SDK and your installed `claude`; Settings can pin either one. Before this, only signed builds could find app updates, and nothing showed the Claude Code version.

## Goals

- See the Choo Choo and Claude Code versions in one place.
- Hear about a new Choo Choo release, and install it, whether the build is signed, unsigned, or installed by Homebrew.
- Hear about a new Claude Code release, and update an installed `claude` from the app.
- Turn each automatic check on or off.
- Get new Claude models without waiting for someone: a new Agent SDK reaches Beta within hours, and a newer installed `claude` is used at once.
- Pick an update channel: Stable (published releases) or Beta (a signed build of every merge to main).
- See what an update brings before restarting into it: every release between your version and the new one, in plain words.
- Never lose a running chat to an update. The restart waits for running chats, and a turn that a restart, quit or crash cuts off picks up again when the app opens.

## Non-goals

- Updating the bundled Claude Code on its own. It changes only with a Choo Choo release (it's inside the signed app); Newest covers the gap with your installed `claude`.
- Keeping a turn alive across the restart. The agent's Claude Code process is a child of the app and stops with it; what survives is the session on disk, which the next launch resumes (decision 0021).
- Restarting terminals and Run scripts. They stop with the app, as before.

## User experience

Settings > Updates has an **Update channel** menu (Stable or Beta, Stable by default), a toggle for each check (both on by default), the current versions, the result of the last check, "Check now" buttons that work even with a toggle off, and an install or update button when one applies. Below the check toggle, **Auto-download new updates** (on by default) controls whether a signed build downloads an update as soon as it's found. Turned off, the card and Settings offer **Download update** instead, and restarting still waits for you either way. The sidebar shows a card when a Choo Choo update is available or downloaded, and a dismissible card for a new Claude Code.

**Dismissing an update.** The Update available and Update ready cards have a **Dismiss** button, which hides the card for that version. The sidebar footer then shows a small **Update** button between the version and the Settings gear. Clicking it does what the card's button would: download the update, upgrade through Homebrew, open the release page, or restart into a downloaded update. Anything that restarts waits for running chats like Restart when idle, and the card comes back so Cancel and Restart now stay in reach. Once a dismissed update has downloaded, the card stays hidden and Update restarts into it. A newer version shows the card again. The app menu's "Check for Updates…" uses the same paths.

![The update card while a chat runs](../media/updates/1-update-ready-while-running.png)

**What's new.** (Release notes before updating. The highlights card shown *after* an update is a separate feature: [whats-new.md](whats-new.md).) Next to the install button, on the sidebar card and in Settings, a **What's new** button opens the release notes of every version after yours up to the update, newest first, each with its date and a link to its release page. The notes are the GitHub release bodies cut down for people using the app: no download steps, PR numbers, authors, docs-only or CI changes, and dependency bumps are left out except a new bundled Claude Code ("Updated the bundled Claude Code"). A change listed in a newer release isn't repeated in an older one.

![What's new](../media/updates/2-whats-new.png)

**Restart when idle.** With no chat running, the button says **Restart to update** and restarts right away. While chats run, the card says how many and the button says **Restart when idle**, with **Restart now** beside it. Restart when idle waits, says "Restarts when the running chat finishes", and restarts the moment the last one does; **Cancel** stops waiting (the update still installs the next time you quit). Restart now restarts at once, and the cut-off chats pick up after.

![Waiting for the running chat](../media/updates/3-restart-when-idle.png)

**Picking up after a restart.** When the app quits, restarts or crashes during a turn, the next launch sends that chat a message in the same Claude Code session telling Claude it was cut off and to carry on, after checking the state of what it was in the middle of. The message is marked "Sent automatically after Choo Choo restarted", and tool calls that were cut off show as stopped. Settings > Updates > **Pick up interrupted chats after a restart** (on by default) turns this off; then the chat gets a note saying what happened instead.

![A chat picked up after a restart](../media/updates/6-picked-up-after-restart.png) The sidebar footer shows the running version next to "Choo Choo": `v<version>` in a packaged build, `<short sha>-dev` under `npm run dev` (hover for version and commit).

## Requirements

1. With its toggle on, each check runs 5 seconds after start and every 6 hours.
2. Signed builds download the update in place and offer "Restart to update". With Auto-download off they stop at "Download update". Turning it back on starts a pending download.
3. Unsigned builds offer `brew upgrade --cask choo-choo` (then relaunch) when Homebrew installed the app, otherwise the release page.
4. The Claude Code version comes from the SDK's `claudeCodeVersion` (bundled) or `claude --version` (installed), compared with `@anthropic-ai/claude-code` on npm.
5. An installed `claude` updates with `claude update`. A bundled one that's behind offers switching to the installed `claude` when one exists, or with Newest, updating the installed one (agents then switch to it).
6. On Beta, the app checks the newest of the recent releases, prereleases included, skipping any that lack this platform's update file (`latest-mac.yml`, `latest.yml`, `latest-linux.yml`), and the updater may download prereleases. On Stable, only the release marked Latest. The updater downloads from exactly the release the check found, not whichever tag GitHub's feed lists first.
7. Never downgrade. Switching from Beta to Stable keeps the beta build until a stable release is newer than it.
8. Every merge to main that changes more than docs publishes a signed, notarized prerelease `v<next>-beta.<run>`, where `<next>` is Release Drafter's next version. It's a draft until all files are uploaded, and it isn't published unless the Mac, Windows and Linux update files are all there. `<next>` comes from Release Drafter's stable draft only, never a leftover beta draft. Only the 10 newest betas are kept, and beta drafts left by cancelled runs are removed.
9. Prereleases never go to Homebrew and never trigger the Release workflow. There's no beta cask: Homebrew users install the stable cask and switch to Beta in Settings, since signed builds update themselves.
10. Each stable release points `Casks/choo-choo.rb` in `Benbentwo/homebrew-tap` at its dmgs (the Homebrew cask workflow, called by Release and runnable by hand). Signed releases get `auto_updates true`.
11. What's new lists every non-draft release after the running version up to the update, newest first; Stable shows only stable releases. On Beta, a stable release in the range stands in for the betas older than it. Each change appears once, under the newest release that lists it.
12. Installing an update that restarts the app (a downloaded update, or a Homebrew upgrade) waits while any chat has a turn running, unless the person picks Restart now. The running count updates every 2 seconds, and the restart happens when it reaches 0.
13. Quitting while turns run marks those chats as interrupted (with the reason: update or quit) before stopping them. A chat still saved as running at launch, with no mark, was cut off by a crash or a killed process.
14. On launch, each interrupted chat whose workspace still exists, isn't archived and isn't continuing elsewhere (phone, cloud, Claude desktop) gets the resume message as a new turn in its own session (`resume` with its session id; Codex chats resume their thread). Out of usage, it joins the top of Up next instead. With the setting off, it gets a note.
15. Beta release notes list every PR merged since the previous beta, since a newer merge cancels a beta build in progress and docs-only merges don't build. Path labels (`docs`, `ci`, `dependencies`, `tests`) only go on PRs that change nothing else, so a feature that touches a workflow or `package.json` stays out of the Maintenance section of the stable notes.
16. A failed in-app download shows one short line (for example "net::ERR_CONNECTION_RESET") and never claims the build is unsigned. A signed build keeps updating in place: the button becomes **Try again**, which restarts the download in the app, with a **Release page** button beside it. Only a release with no update file for this build (an `update-not-available` answer or a "Cannot find latest-mac.yml" error) sends Download to the release page.
17. Settings › General › Claude Code is **Newest** by default: agents run your installed `claude` when its `claude --version` is newer than the bundled copy, else the bundled one. The installed version is read at launch (new chats and the model list wait for that read) and on every Claude Code check. Unknown versions keep the bundled copy. **Bundled** and **My installed claude** pin one. A `bundled` saved before Newest existed (the old default) moves to Newest once (`claudeBinaryUpgraded`).
18. Dependabot's Agent SDK PRs merge themselves: the hourly Merge SDK bumps workflow squash-merges a Dependabot PR that changes only `package.json`/`package-lock.json` for the SDK once its `check` job and every other check pass, then starts CI and a published Beta build on main (a merge made with the job token starts no workflows on its own).

## Design

- [`src/main/updater.ts`](../../src/main/updater.ts): both checks, update method detection (`codesign` Developer ID check, Homebrew Caskroom), installs, menu dialog.
- [`src/shared/updates.ts`](../../src/shared/updates.ts): `UpdateStatus` and version parsing and comparison.
- [`src/renderer/src/components/Updates.tsx`](../../src/renderer/src/components/Updates.tsx): Settings tab, sidebar cards and the footer Update button (`FooterUpdateButton`). The dismissed version is kept in localStorage (`choo-choo:dismissed-app-update`), shared by the card and the footer.
- `Api`: `updateStatus`, `checkForUpdates`, `installAppUpdate`, `updateClaude`, `onUpdateStatus`.
- Settings: `checkAppUpdates`, `autoDownloadUpdates`, `updateChannel`, `checkClaudeUpdates`, `resumeAfterRestart`.
- [`src/shared/releaseNotes.ts`](../../src/shared/releaseNotes.ts): parses release bodies (`parseNotes`, `cleanItem`) and picks the releases between two versions (`notesBetween`). The main process fetches the 100 most recent releases once per update (`Api.releaseNotes`).
- [`src/shared/restart.ts`](../../src/shared/restart.ts): `Chat.interrupted`, the resume message, which chats to resume, and the card's wording. Why resume the session rather than keep the process alive: [decision 0021](../decisions/0021-restart-waits-then-resumes.md).
- `src/main/updater.ts` takes a `busy` count from `agent.runningCount()`; `installAppUpdate({ now })` and `cancelRestart()` drive the wait. `agent.markInterrupted()` runs in `before-quit`; `resumeInterrupted()` in `src/main/index.ts` runs 3 seconds after launch. `store.load()` marks chats still saved as running.
- `AppUpdateStatus.running` and `restartWhenIdle` carry the wait to the UI.
- [`.github/workflows/beta.yml`](../../.github/workflows/beta.yml): runs after Release Drafter on each push to main, creates a draft prerelease, builds with `--publish never` and uploads the dmg, zips, blockmaps and `latest-mac.yml` with `gh` under hyphenated names (GitHub would turn the space in `Choo Choo-…zip` into a dot, and the yml names `Choo-Choo-…zip`) (electron-builder's own publishing once made a second, published release under the same tag with half the files), checks signing, publishes once every update file, and every file those list, is there, prunes old betas and stray beta drafts. Manual runs are dry runs by default. Why prereleases and not drafts: [decision 0015](../decisions/0015-beta-channel-uses-prereleases.md).
- Dependabot opens a PR for each new Agent SDK; [`.github/workflows/sdk-automerge.yml`](../../.github/workflows/sdk-automerge.yml) merges it once its checks pass and starts the Beta build. A stable release still ships it to Stable users. See [decision 0033](../decisions/0033-new-claude-models-without-a-hand-merge.md).
- [`src/main/claudeBinary.ts`](../../src/main/claudeBinary.ts): `claudeSource()` picks the binary with `pickClaude` (`src/shared/updates.ts`) from the cached installed version (`refreshInstalledClaude`, `installedClaudeRead`).

## Compliance, privacy and security

- Runs only the unmodified Claude Code binary (`--version`, `update`), per [decision 0001](../decisions/0001-official-claude-access-only.md).
- Sends anonymous GET requests to api.github.com (latest release, or the 30 most recent on Beta, and the 100 most recent for What's new) and registry.npmjs.org (latest Claude Code). No user data.
- Release notes render as plain text, never as HTML or Markdown, so a release body can't inject markup.
- Resuming sends a fixed message into the chat's existing session through the Agent SDK, like the person typing it.

## Testing

`test/updates.test.ts` covers version parsing and comparison, including numeric beta ordering (`beta.10` after `beta.9`), and shortening updater errors. `test/release-notes.test.ts` covers cleaning release bodies (stable and both beta formats) and picking releases per channel. `test/restart.test.ts` covers which chats resume. Install paths need a packaged build to try by hand.

The screenshots come from the real app with the demo stand-ins (`node scripts/demo/record.cjs app-updates resume-after-restart` with `CHOO_DEMO_SHOTS`): `CHOO_DEMO_UPDATE` gives a source build a made-up downloaded update and release list, and the resume scene really quits the app mid-turn and opens it again.

## Rollout

Both toggles default on and the channel defaults to Stable. Betas reach only people already on a signed build, so the first signed stable release has to go out first. Older saves pick up the defaults through `DEFAULT_SETTINGS`.

## Open questions

- None.

## Future work

- Show which Claude Code the next Choo Choo release bundles.
- Hold automatic starts (automations, Up next) while a restart waits, so a busy app still gets to idle.
