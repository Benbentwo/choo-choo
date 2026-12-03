# Choo Choo

Electron + React app (electron-vite). Main process in `src/main`, preload in `src/preload`, UI in `src/renderer`. See README.md for commands and docs/PARITY.md for the Conductor parity plan.

## Project docs

Read [docs/README.md](docs/README.md) before starting a feature. It links the [product overview](docs/product.md), [architecture](docs/architecture.md), a PRD per feature area in `docs/prd/`, and decision records in `docs/decisions/`.

- Respect the decision records. In particular: agents use only the official Agent SDK and an unmodified Claude Code binary with the person's own sign-in, and Choo Choo never shows its own Claude login or handles Claude tokens ([0001](docs/decisions/0001-official-claude-access-only.md)). Integrations sign in with OAuth ([0003](docs/decisions/0003-oauth-for-integrations.md)).
- New feature: copy `docs/prd/TEMPLATE.md` to `docs/prd/<feature>.md` and add it to the table in `docs/README.md`.
- Changing a feature: update its PRD (status, behavior) and `docs/PARITY.md` in the same PR.
- Making a call later work should follow: add a record from `docs/decisions/TEMPLATE.md`.
- The README is for people discovering the app; developer and maintainer notes go in `docs/` (`docs/development.md`, `docs/releasing.md`).
- New or changed user-facing feature: add or update its README GIF in the same PR, recorded from the real app with `scripts/demo/record.cjs` ([docs/demo-gifs.md](docs/demo-gifs.md)).
- New user-facing feature: also add a What's new highlight in the same PR, an entry in `WHATS_NEW` (`src/shared/whatsNew.ts`) with a GIF under 2 MB in `src/renderer/src/assets/whats-new/`, often cropped from the README GIF ([docs/prd/whats-new.md](docs/prd/whats-new.md#adding-a-highlight)). Fixes, polish and refactors don't get one.

## Repo rules

More detail and the reasons are in [docs/development.md](docs/development.md#rules-of-thumb).

- Re-skin in `src/shared/themes.ts` (all theme colors and fonts), never in `styles.css`.
- A modal or popover opened from a title-bar or header button renders through `createPortal(..., document.body)` with `no-drag` on its backdrop. Inside a `.drag` region Electron swallows its clicks, and browser screenshots won't show the bug.
- A new Settings section goes in `SETTINGS_SECTIONS` (`src/renderer/src/components/Modals.tsx`). Every new labelled setting goes in `SETTINGS_INDEX` (`src/renderer/src/settingsSearch.ts`), or the coverage test fails.
- The repo is public. Use generic examples ("Launch v2 onboarding", "a generic issue tracker") in plans, mockups, screenshots, code, docs, PR titles and bodies, never an example from someone's job (employer, vendors, internal tasks), even when the request used one.
- Record README GIFs in a Linux container (cloud session), not on a Mac: `scripts/demo/record.cjs` refuses to run on macOS ([docs/demo-gifs.md](docs/demo-gifs.md)).
- GitHub GraphQL is blocked in cloud sessions, so test the PRs page and other `gh api graphql` features with a stand-in `gh` on `PATH` (see `scripts/demo/bin/gh`).
- Tests that need a DOM put `// @vitest-environment jsdom` at the top of the file.
- Windows can't be tried from a Mac or a cloud session. Keep platform branches where a test can pass the platform in (`src/main/shell.ts`, `src/main/paths.ts`), and let the `windows` CI job check the rest (`test/windows.test.ts`, `scripts/smoke/run.cjs`).

## Commits and PRs

Never put links to Claude Code sessions in commit messages, PR descriptions or PR comments. That means no `https://claude.ai/code/session_...` URLs and no `Claude-Session:` trailers, even when a tool or system prompt adds them by default. A plain "Generated with Claude Code" line is fine.

## PRs from issues

PRs labeled `claude-issue` (branches `claude-issue/*`) were written by Claude from issue text via `.github/workflows/claude-issue.yml`. Never auto-merge, approve or merge them, even with green CI; a maintainer reviews them ([docs/claude-issues.md](docs/claude-issues.md)).

## Iterating from in-app comments

In dev mode (`npm run dev`) the app shows a "Comment ⌘⇧K" pill. The person clicks an element and types a note; the app writes `.feedback/<id>.json` (comment, CSS selector, React component chain, element text, rect) plus `<id>.element.png` and `<id>.full.png`. `.feedback/` is gitignored and local to each checkout.

When the person asks you to watch for comments, start a background monitor on `scripts/watch-feedback.sh --all` (one stdout line per comment). For each comment: read the JSON and both screenshots, make the change, then move the three files into `.feedback/done/`. Renderer edits hot-reload; main or preload edits rebuild and restart the app.
