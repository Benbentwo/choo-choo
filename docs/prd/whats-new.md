# PRD: What's new after an update

| | |
|---|---|
| Status | Shipped (PR #194) |
| Owner | Claude |
| Requested by | Ben, 2026-12-02 |
| Last updated | 2026-12-03 |

## Problem

Choo Choo ships a beta on every merge and a stable release most weeks, and new features land quietly. After an update restarts the app, nothing says what changed or where to find it. The release notes in the update card ([update checks](update-checks.md#user-experience)) are read *before* updating, as a list of PR titles. Nothing shows the feature itself once it's here.

The request: after the app updates and restarts, the first launch shows a card with a GIF of each new feature, and can point at where it lives in the app.

## Goals

- The first launch after an update shows that update's highlights, each with a short looping GIF, a title and a sentence or two.
- "Show me" takes you to the feature and spotlights it.
- A fresh install, or an update with no highlights, shows nothing.
- You can reopen the card later, see every highlight so far, and turn it off.
- Every new user-facing feature ships with a highlight, so every update that brings one shows the card.

## Non-goals

- Fetching highlights from the internet. They're bundled with the build, so the card works offline and shows exactly what the running build has.
- Replacing the release notes. Those still list every change, and still show before updating. This is a handful of hand-picked features, shown after.
- Naming the next version's headline feature on the "Restart to update" card. The running build only contains its own highlights; the downloaded one's would need a remote fetch.
- A general onboarding tour.

## User experience

**After an update.** On the first launch after Choo Choo updates, a card opens over the app. Each highlight is a slide: the GIF across the top, autoplaying in a loop, then the title and a short description. Every new feature since the last version you opened goes in this one card, including features from versions you skipped, oldest first. An update with no new features shows no card.

With more than one slide, the ‹ › buttons, the dots, the arrow keys and a horizontal swipe on the trackpad move between them, and a counter says "1 of 3". The footer has **Skip** on every slide, then **Show me** (when the highlight points at something), then the primary button: **Next** on earlier slides, **Got it** on the last. A single highlight has no Skip, no counter and no arrows, only Show me and Got it.

Skip, Esc, a click outside the card, or Got it on the last slide closes the card and marks every highlight in it as seen, including slides you didn't reach. None of them show again.

**Show me** closes the card, opens the place the feature lives (for example Settings › Updates), dims the window except the feature and puts a small popover beside it with the title and Got it. Clicking anywhere or Esc ends it. If the feature isn't on screen (say it needs an open workspace), the card just closes.

**Later.** The command palette has **What's new**, and Settings › Updates has **See highlights** next to the **Show highlights after updates** toggle (on by default). Both show the newest release's highlights that this build has. **All highlights** (in the card's header, next to See highlights in Settings › Updates, and **What's new: all highlights** in the command palette) lists every highlight this build has, grouped by release, newest first, each with a small GIF, its title and description. Clicking one opens the card at it, with the rest of that release's highlights around it. With the toggle off, updates mark their highlights seen without showing them, so turning it back on doesn't bring a backlog.

**Which highlights.** Every highlight for a version after the last one you opened, up to the running version, oldest first. Betas count as the release they lead up to: 0.4.1-beta.98 shows the 0.4.1 highlights. A highlight added later in the beta cycle shows on the next beta, and the stable 0.4.1 doesn't repeat any you've seen.

## Requirements

1. Highlights live in [`src/shared/whatsNew.ts`](../../src/shared/whatsNew.ts) (`WHATS_NEW`): `{ version, id, title, body, gif, target?, action? }`. `version` is a release (x.y.z). `id` is unique forever. `target` is a `data-tour` value. `action` opens a Settings section.
   - Entries are only for **user-visible features**: something a person can see or do that they couldn't before. Fixes, performance, refactors, docs and dependency bumps belong in the release notes, not here. A release with no entry shows no card.
2. GIFs live in `src/renderer/src/assets/whats-new/`, are 800 px wide or less, under 2 MB, and loop. A test fails when a GIF is missing or too big.
3. The main process keeps `lastSeenVersion` and `seenHighlights` in `state.json`. On launch, before anything else saves state, it decides the card:
   - No `state.json` (fresh install): record this version and every highlight up to it; show nothing.
   - Otherwise: highlights with `version <= release(current)` whose id isn't in `seenHighlights`, sorted by version. A `state.json` from before this feature (no `lastSeenVersion`) counts as an update, not a fresh install.
   - Nothing to show: record this version straight away.
   - Highlights off: record them as seen without showing.
   - `lastSeenVersion` never goes down, so a downgrade, or `npm run dev` at 0.1.0 sharing the data folder, shows nothing and changes nothing.
4. All pending highlights, across every version since the last one opened, go in one card. With several, ‹ ›, dots, arrow keys and a horizontal trackpad swipe move between slides. One swipe moves one slide, and momentum doesn't skip ahead. A "1 of N" counter shows. The primary button says **Next** until the last slide, then **Got it**.
5. **Skip** is in the footer on every slide when there's more than one. Skip, Esc, a click outside the card and Got it all close the card and mark every highlight in it seen. Nothing is marked seen until then.
6. "Show me" runs the action, then looks for `[data-tour="<target>"]` for up to 1.5 s, scrolls it into view and spotlights it. If it never appears, or disappears, the spotlight goes away. No new dependencies.
7. The card and spotlight render through `createPortal(..., document.body)` with `no-drag`, above Settings. Esc closes only the top layer.
8. The command palette's **What's new** and Settings › Updates **See highlights** reopen the card with the newest release's highlights (`latestHighlights`), without changing what's seen.
9. **All highlights** lists every highlight up to the running release (`highlightHistory`), newest release first, in the order they're listed within one. Picking one opens the card at it, without changing what's seen.
10. Every PR that adds a user-visible feature adds its highlight (CLAUDE.md). The test checks that every `target` exists as a `data-tour` in the renderer.

## Design

- [`src/shared/whatsNew.ts`](../../src/shared/whatsNew.ts): the entries, and pure functions: `whatsNewOnLaunch` (what to show and what to save on launch), `markSeen`, `latestHighlights`, `availableHighlights`. Version comparison reuses `compareVersions` from [`shared/updates.ts`](../../src/shared/updates.ts).
- [`src/main/whatsNew.ts`](../../src/main/whatsNew.ts): runs `whatsNewOnLaunch` once, right after `store.load()` (which notes whether `state.json` existed, `store.freshInstall()`), and serves it.
- `Api`: `whatsNew()` returns `{ pending, recent, all }`; `whatsNewSeen(ids)`. The renderer asks on mount, so there's no race with the window loading.
- `AppState`: `lastSeenVersion`, `seenHighlights`. `Settings.showWhatsNew` (default on).
- [`src/renderer/src/components/WhatsNewCard.tsx`](../../src/renderer/src/components/WhatsNewCard.tsx): `WhatsNewHost` (mounted in `App.tsx`), the card, `Spotlight` and `openWhatsNew()`. GIFs are found by file name with `import.meta.glob`, so Vite fingerprints them into the build. A Settings action sends `choo:settings-tab`, so it switches section even when Settings is already open.
- Why highlights are remembered by id and betas count as their release: an entry keyed `0.4.1` sorts above every `0.4.1-beta.N` by semver, so a strict `lastSeen < version <= current` range would hide it from beta users until the stable release, and keying by beta number would show it again at the release.

### Adding a highlight

1. Give the feature's element a `data-tour="<name>"` if Show me should point at it.
2. Record a GIF (below) into `src/renderer/src/assets/whats-new/<id>.gif`.
3. Only for a user-visible feature (see requirement 1). Add an entry to `WHATS_NEW` with the version it ships in: the next stable version, which is Release Drafter's draft (`gh release list` shows it as Draft). If a `feature` label bumps the next version past it, change the entry to match.

### Recording a GIF

Record the real app (`npm run dev` works; `CHOO_WHATS_NEW=0.4.1 npm run dev` shows that version's card on every launch without saving anything).

1. On a Retina Mac, press ⌘⇧5, choose **Record Selected Portion**, and draw a region about 400×225 points around the feature (800×450 pixels). Keep it short: 3–8 seconds of one action. Stop from the menu bar; the `.mov` lands on the Desktop.
2. Convert it:

   ```sh
   scripts/make-whats-new-gif.sh ~/Desktop/Screen\ Recording.mov <id> [start-seconds] [duration-seconds]
   ```

   It needs `ffmpeg` (`brew install ffmpeg`) and runs:

   ```sh
   ffmpeg -ss 0 -t 6 -i in.mov \
     -vf "fps=12,scale='min(800,iw)':-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" \
     -loop 0 src/renderer/src/assets/whats-new/<id>.gif
   ```

   It prints the size and fails over 2 MB. Trim it, set `FPS=8`, or record a smaller region.

3. Open the first and last frames it prints and check all four edges. Nothing should be sliced: no half a message bubble, a composer border on the frame edge, or slivers of a neighbouring panel. The card shows the whole image (`object-contain`), so whatever the GIF cuts off, people see cut off.

The README GIF tooling ([demo-gifs.md](../demo-gifs.md)) records scripted scenes in a Linux container instead; its video converts the same way. To cut a highlight from a README GIF, pass `CROP=W:H:X:Y` (in the source's pixels, 16:9, at least about 520 wide so the card doesn't blow it up): `CROP=524:295:212:330 scripts/make-whats-new-gif.sh docs/media/gifs/prompt-suggestions.gif prompt-suggestions`. Leave margin around the feature and put the edges on blank areas, then check the frames as in step 3.

## Compliance, privacy and security

- No Claude access, no sign-in, no network: highlights and GIFs ship inside the app.
- `state.json` gains a version string and a list of highlight ids.

## Testing

`test/whats-new.test.ts` covers fresh installs (stable and beta), the version range, several highlights across skipped versions in one card (and Skip clearing them all), betas counting as their release, beta to stable without repeats, versions with no highlights, downgrades, installs from before this feature, the setting off, the All highlights grouping, that every bundled GIF exists and is under 2 MB, and that every Show me target is a `data-tour` in the renderer. By hand: `CHOO_WHATS_NEW=0.4.1 npm run dev`, then Show me, Esc, and both reopen paths. To try several slides, temporarily add entries for the same version.

## Rollout

On by default (`showWhatsNew`). Existing installs have a `state.json` without `lastSeenVersion`, so the first update with this feature shows its highlights; installs after that remember from then on.

The first release with highlights, 0.4.1, has six: `auto-download`, `chat-outline`, `slack-links`, `ask-button`, `prompt-suggestions` and `suggest-change`. The last three were added after beta 112 updated with no card: those features had shipped without highlights, which is why every new feature now adds one. Their GIFs are cropped from the README recordings (`scripts/demo/record.cjs` scenes `update-dismiss`, `chat-outline`, `slack-link`, `ask`, `prompt-suggestions` and `suggest-change`), which is another way to make one: crop the scene's video to a 16:9 region with `CROP=` (see Recording a GIF). The first `prompt-suggestions` crop was too tight and looked cut off in the card, which is why the script now prints frames to check.

## Open questions

- None.

## Future work

- Highlights that need a workspace open (a target inside a chat or the Changes panel) could pick one, or say why Show me can't.
