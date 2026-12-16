# PRD: Train sounds for agent alerts

| | |
|---|---|
| Status | In review |
| Owner | Ben |
| Requested by | A user, in issue #142 (2026-11-19) |
| Last updated | 2026-12-15 |

## Problem

The only sound Choo Choo makes is the system notification sound, and only while the app is in the background. Issue #142 asked for "an option to change when an agent needs my attention to make a small sound", ideally train sounds, and different sounds for different moments.

## Goals

- Pick a sound for when an agent finishes, and a separate one for when it needs you (a question or a permission request).
- Train sounds that fit the app's name, heard before picking.
- Hear it while working in another workspace of the app, not only when the app is in the background.

## Non-goals

- Custom sound files, per-project or per-workspace sounds, a volume slider. The system volume covers volume.
- Sounds for review updates, add-ons or Duet. They keep the system notification sound.

## User experience

Settings › General, under Notifications, has two rows: **Sound when done** and **Sound when it needs you**. Each is a menu: System notification sound (the default, the behavior before this), Steam whistle, Choo choo, Diesel horn, Crossing bell, Station chime, No sound. Picking a train sound plays it, and a **Play** button next to the menu plays it again.

A train sound plays when the alert happens unless the window is focused on that very workspace. It plays even with Notifications off. With a train sound or No sound picked, the notification banner (if on) is silent, so you never hear two sounds.

## Requirements

1. `Settings.soundDone` and `Settings.soundAsk` (`AlertSound`, [`src/shared/sounds.ts`](../../src/shared/sounds.ts)); missing means `system`, so existing saves keep their behavior.
2. A finished turn uses `soundDone`; a question or permission request uses `soundAsk`.
3. A train sound plays whenever the alert happens, unless the window has focus and the selected workspace is the alert's.
4. Any choice but `system` makes the notification silent.
5. Picking a sound in Settings plays it; Play replays it.
6. Both rows are in `SETTINGS_INDEX`.

## Design

- The sounds are synthesized with Web Audio in [`src/renderer/src/sounds.ts`](../../src/renderer/src/sounds.ts) (`playSound`, `scheduleSound`): a three-note chord whistle with a breath of noise, low-passed noise chuffs, a detuned sawtooth chord horn, and struck-bell partials for the bell and chime. No audio files ship, and nothing is copied from elsewhere.
- Main ([`src/main/index.ts`](../../src/main/index.ts), `alertSoundFor`) sends `alert:sound` (sound, workspaceId) from `notifyDone` and `notifyAsk` and sets the notification's `silent`. The renderer (`App.tsx`, `onAlertSound`) decides whether you're already looking at the workspace and plays it.

## Compliance, privacy and security

Nothing leaves the machine. No Claude access or sign-in involved.

## Testing

`test/sounds.test.ts` covers the setting lookup. The sounds were rendered offline in Chromium (`OfflineAudioContext`) and checked for level and shape. The `train-sounds` demo scene records the Settings rows.

## Rollout

Default stays the system sound; nothing changes until a sound is picked.

## Future work

- Sounds for review updates and add-on notifications.
