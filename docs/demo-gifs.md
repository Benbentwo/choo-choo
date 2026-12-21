# README GIFs

The GIFs in the README (`docs/media/gifs/`) are recorded from the real, built app, not mocked up. Any user-facing feature should add a GIF or update the one it changes, in the same PR.

## How recording works

`scripts/demo/record.cjs` launches the built Electron app under Playwright, drives it like a person would (a drawn pointer, typed messages, clicks), records a video and turns it into a GIF with ffmpeg. Each run starts from a throwaway world (`scripts/demo/setup.sh`): a fake `HOME` with two small sample repos, `trailhead-web` and `trailhead-api`, each with a local bare `origin`, added to the app as the project "Trip checkout".

No model is called. `scripts/demo/bin/` goes first on the app's `PATH`, and Settings is set to use the installed Claude Code, so the app runs these stand-ins:

- `bin/claude` speaks enough of the Agent SDK's stream-json protocol to replay scripted turns. A turn is picked by matching the prompt against `match` regexes in a script under `scripts/demo/scripts/`. Steps stream text, show tool calls (a `writeFile` really writes the file, so Changes and diffs are real), and can call the app's own MCP tools (`"mcp": "choo"`), so `send_to_thread` and `start_workspace` really create threads, branches and worktrees. The app's naming prompts get titles from the script's `titles`. Other one-shot prompts (the review lessons one, Home's Slack and Notion mentions) get the `reply` of the first of the script's `oneShots` whose `match` fits. A script's `include` lists other scripts whose titles, turns and oneShots come after its own (`home-recent.json` reuses `workspaces.json` and `projects.json`).
- A script step with `"bash"` really runs that shell command, so stopping has a real process to end, and a turn with `"stuck": true` plays a Claude Code that ignores Stop (interrupts, its input closing and SIGTERM) until it is force stopped. The `stop` scenes use them.
- `bin/gh` answers the PRs page searches from a JSON file and fails everything else. With a `pr` entry it also plays one open PR on whatever branch a workspace has checked out (author, viewer, the worktree's HEAD and committed changes as the PR's files), and saves submitted reviews to `$CHOO_DEMO_DIR/reviews.jsonl`; the `ai-review` scene uses it. `pr.branches` gives branches ending in a key their own number, title and author (the `project-prs` scene), and optionally `draft: true` or a `review` decision (`home-recent`). `gh pr view <number>` answers for any PR in those lists, with head branch `branch` or `pr-<number>`; the `add-pr` scene's `prep` pushes that branch and gives trailhead-web a github.com origin so the PR opens without a clone. `pr.body` is the PR's description for `gh pr view --json title,body`, and `gh pr edit` saves a new title and body to `$CHOO_DEMO_DIR/pr-description.json` (the `pr-description` scene). The searches may share one request (`involved` with `assigned`, `review` with `viewer`); a JSON key per search fills it, `viewer` sets the login, and a `review` entry's `requested` (logins, or `@team`) fills its review requests. A `watch` map (owner/repo to open items with `number`, `title`, `author`, `size`) answers an automation's watched-repo list, `gh api user` and the PR details its conditions read (the `automation-rules` scene).
- `bin/gemini` plays Gemini CLI's `--output-format stream-json`: a session, a file read and one canned answer, whatever the prompt (the `model-providers` scene).
- `CHOO_DEMO_UPDATE` (a scene's `update` option, read by `src/main/updater.ts` in source builds only) gives the app a made-up downloaded update and release list, so the update card and What's new show without GitHub. The file's `state` is `ready` (downloaded) unless it says `available`, which plays a download that finishes after a moment. Restarting just shows "Restarting…".
- `CHOO_DEMO_ARTIFACTS` (always set by the recorder, read by `src/main/artifacts.ts` in source builds only) answers claude.ai artifact links from `scripts/demo/artifacts/<id>.html` on the artifact tabs' session, so the `artifacts` scene shows a made-up artifact without signing in. Webviews record videos of their own; the recorder makes the GIF from the window's, the longest. Over a webview the page gets no mouse moves, so a scene sets `d.overWebviews = true` to move the drawn pointer itself.

A scene's `memory` option writes orchestrator and project memory files under `~/choo-choo/memory` before the app starts (`review-memory` seeds the Trip checkout project's). A scene can call `d.startGif()` to start the GIF at that point (a moment before), so setup another GIF already shows isn't repeated (`resolve-threads` uses it). A scene gets a second argument, `relaunch()`, which closes the app and opens it again on the same world (the `resume-after-restart` scene uses it to cut a turn off). Scenes with `opts: { noGif: true }` only take screenshots. The 💬 Comment and ❓ Ask bubbles are hidden unless a scene sets `opts: { bubbles: true }` (the `ask` scene, whose answers are the script's `oneShots`).

Everything else (sidebar, worktrees, diffs, split panes) is the app's own code.

## Recording

```sh
npm run build
npm i -g playwright   # or anything that puts playwright on NODE_PATH
NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1600x1000x24" node scripts/demo/record.cjs            # every scene
NODE_PATH=$(npm root -g) xvfb-run -a -s "-screen 0 1600x1000x24" node scripts/demo/record.cjs prs-page   # one scene
```

Don't record on a Mac: macOS ignores the fake `HOME` for the app's data folder, so the app would open your real `~/Library/Application Support/Choo Choo` and add the sample repos and demo settings to it. The recorder refuses to start there. `CHOO_DEMO_SHOTS=<dir>` also saves the screenshots a scene asks for with `d.shot('name')`, which is the quickest way to check a scene while writing it. `CHOO_DEMO_NO_GIF=1` runs a scene without video, screenshots only, and a scene that gets stuck saves `<scene>-failed.png` there. Record in a Linux container. There `node-pty` has no prebuilt binary, so the terminal panel stays closed until you build it once: it uses N-API, so `cd node_modules/node-pty && npx node-gyp rebuild` (against Node's headers) also works in Electron. The `run-in-terminal` scene needs it.

## Adding a scene

1. Add a scene to `scenes` in `record.cjs`. `d.click(locator)` moves the pointer there and clicks, `d.type(text)` types, `d.menu('toggle-right')` runs an app menu command, `d.side(text)` finds a sidebar row.
2. If agents talk, add a script in `scripts/demo/scripts/` and pass it as `script`. Put more specific `match` patterns first; the first match wins.
3. Keep it short (about 15 to 30 seconds) and the file small (under about 5 MB): GIFs are 1000 px wide at 8 fps. Trim waits rather than lowering quality.
4. Use only made-up names: the Trailhead sample repos, people like `maya-chen`, and avatars drawn as letter tiles (the recorder never fetches real GitHub avatars).
5. Embed it in the README next to the feature's bullet, with alt text that says what happens.
