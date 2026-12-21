# PRD: Add-ons

| | |
|---|---|
| Status | Shipped: views, permissions and the host API (PR #55); background pages, orchestrator tools and project pins (PR #56); project files for add-ons (PR #58); buttons in the app (PR #64); pull requests by number and files in a workspace (PR #66); developing add-ons from a folder with reload on save; custom icons for add-ons, views and buttons; the thread and project a workspace belongs to; listing projects and threads, and starting work in a thread; starting a thread in a project. The Plan board, the first real add-on, is in its own repo and uses the first three |
| Owner | Claude (project thread) |
| Requested by | Ben, 2026-11-09 ("How do we support add-ons that expand functionality? Organizations can have a private add-on … so that the main project can stay open-sourced.") |
| Last updated | 2026-12-21 |

## Problem

People want Choo Choo to do things that don't belong in the core app for everyone: Ben's workplace plans large pieces of work visually and wants that to drive many workspaces at once. Organizations also need their own extensions (deploy gates, ticket systems, house styles) that only their team gets, while the app stays open source. Today the only ways to extend the app are a fork or a PR.

## Goals

- Anyone can add views and behavior to Choo Choo without changing the app.
- An organization ships add-ons to its team from a private repo. Nothing about them is public.
- Turning on an add-on is an informed choice: you see what it can do first, and it can't do more.
- Our own extensions are built the same way, starting with the Plan board (a visual plan that runs many worktree workspaces).

## Non-goals

- A Choo Choo add-on registry, store, server or account.
- Add-on code in the main process or the app window. See [decision 0006](../decisions/0006-add-ons-are-claude-code-plugins.md).
- Changing how Claude Code plugins work. Skills, hooks and MCP servers stay Claude Code's.

## User experience

**Getting an add-on.** Settings › Add-ons lists add-on sources (git repos; the same list as plugin marketplaces), the add-ons they offer, and what's installed. "Add source" takes `owner/repo`, a git URL or a folder path; private repos work through your own git and GitHub access. Install puts the add-on on your Mac but doesn't turn it on.

**Turning it on.** The switch opens a panel that says what the add-on adds ("Board in the sidebar, Notes as a tab beside each workspace") and lists each permission in plain words with a one-line explanation. "Turn on" starts it. "Permissions" shows the same list any time. Turning it off removes its views at once.

![The permissions panel in Settings › Add-ons](../media/add-ons-permissions.png)

**Using it.** An add-on's views appear in up to three places: the sidebar's top list (below Search), under each project (above its workspaces), and as a tab in the right panel beside a workspace. Views follow the app's theme. Each view is labelled with the add-on it comes from.

![The example add-on's board in the sidebar and under a project](../media/add-ons-board.png)

**Buttons in the app.** An add-on can also put buttons in the app's own interface: at the top of a workspace beside Review and the pull request button, on a workspace's or a project's row in the sidebar, on its own view's row, and in the ⌘K palette. Each button's tooltip says which add-on it comes from. Pressing one opens one of the add-on's views, or has the add-on do something in the background. The panel that turns the add-on on lists every button and where it goes.

![The example add-on's buttons: a tick beside Create PR, a note button on a workspace's row, and a + on its own Board row](../media/add-ons-buttons.png)

**In the background and for the orchestrator.** An add-on can keep working while its views are closed, and can give the orchestrator tools ("leave a note on each workspace saying what's left"). The panel that turns it on says so and lists the tools by name. Tools that only read run without asking; the others follow the orchestrator chat's permission setting.

**A project's add-ons.** A project can list the add-ons its team should have in its `choo-choo.json` (`addons.sources`, `addons.required`, `addons.recommended`). The project then shows "Set up Plan board" in the sidebar, and Settings › Add-ons opens with "acme-web asks for these add-ons": each with Install or Turn on, and "Not now" for recommended ones. Nothing is added or installed without a click.

**Developing one.** **Develop add-on…** in Settings › Add-ons loads a folder: one add-on, or the root of a marketplace repo with many. Choo Choo installs what it holds and reads it from the folder in place. Saving a file reloads the add-on's views and restarts its background page; saving its manifest reads the manifest again. Add-ons read from a folder show a Dev badge with Reload and Inspect (DevTools for its views and background page), and the ⌘K palette has Reload and Inspect for each add-on. A reload that breaks the manifest, or asks for new permissions, says so. If the folder's marketplace is already added from GitHub, Choo Choo asks before swapping it for the folder; settings and data carry over.

**When something's off.** A row shows why an add-on isn't running: "Can't be loaded" with the manifest's problems, "Its plugin is off in Settings › Plugins", or "Paused: it asks for new permissions" with a Review button after an update that asks for more.

## Requirements

1. An add-on is an installed Claude Code plugin whose folder has a `choo-choo.addon.json`. Plugins without one are untouched.
2. A manifest with a problem is not loaded, and every problem is listed. A manifest for a newer API version says "Needs a newer Choo Choo".
3. Installed is not on. Nothing from an add-on is served or callable until the person turns it on after seeing its permissions.
4. Turning on fails if the add-on's permissions differ from what was shown. A version that asks for more pauses until reviewed.
5. Views run in frames with `sandbox="allow-scripts allow-forms"` (opaque origin, no Node, no preload, no storage, no popups, no top navigation) under a content security policy that allows only the add-on's own files and the hosts in its `net:` permissions.
6. Only files inside the add-on's folder are served, after resolving symlinks; dotfiles and dot-folders never are.
7. Every host API call is checked in the main process: the method must exist, the add-on must hold its permission, and arguments are validated. The view's identity comes from which frame sent the message, never from what it says.
8. Add-ons see live, non-orchestrator workspaces only. Reading chat transcripts is its own permission. With `workspaces:read`, a workspace also carries the id and title of the thread that owns it and its project's name, so an add-on can link work to a whole thread. With `projects:read` it can list the projects in the sidebar, each with its repositories and its threads' ids, titles and whether they are resolved. That is all an add-on learns about threads: never their messages or status, not even of a thread it started. Listing has its own permission because it shows names of threads that have no workspace an add-on could see; the cost is that an add-on asking for it doesn't load on versions from before it existed. Hidden repositories are left out. The `workspaces` event also fires when a workspace moves, when a project or thread is added, renamed, deleted, resolved or reopened, and when a project's repositories change.
9. Workspaces an add-on starts are ordinary workspaces, record which add-on started them (`Workspace.addonId`), and run with the person's default model and permissions. An add-on can have at most 8 agents running at once, its workspaces and the threads it started counted together. Started with a `threadId`, a workspace is that thread's own, exactly as if the thread had called `start_workspace`: it sits under the thread, the thread gets its updates, it starts on the project's workspace model, and its task asks for a handoff report when usage savings are on. A resolved thread reopens. An unknown thread, or a repository the thread's project doesn't list, is refused before anything is made.
10. Each add-on gets 1 MB of its own storage, readable by no other add-on.
11. With no add-on turned on, startup does no extra work and the app looks as before.
12. A background page is one more sandboxed frame per add-on, in a window that is never shown, with the add-on's own permissions and nothing more. The window exists only while an add-on that is on has a background page, and doesn't keep the app from quitting.
13. An add-on's tools are fixed by its manifest, need a background page and the `orchestrator:tools` permission, and are shown by name before it is turned on. A manifest whose tool schema can't be read is not loaded.
14. A tool call reaches only the background page of the add-on that listed the tool, and only an answer to a call that page was given is accepted. A tool that doesn't answer in five minutes fails; so do pending calls when the page restarts.
15. Pins never act on their own. Only `owner/repo` and git URLs are accepted as pinned sources (never folders), only ids the project's file names can be installed through it, and installing still ends at the permissions panel.
16. The only project files an add-on can touch are text files (`.md`, `.json`, `.txt`, `.yaml`, `.yml`, at most 1 MB) under `.choo-choo/` in a project's main checkout, with separate permissions to read and to write. Dotfiles, other paths and anything reached through a symlink are refused. With the read permission an add-on can also read the same kind of file under `.choo-choo/` in a workspace's worktree, so a plan an agent wrote there can be brought over without the agent writing outside its worktree. Writes only ever go to the main checkout.

17. An add-on's buttons are fixed by its manifest (`actions`), need the `ui:buttons` permission, and are listed with their places before it is turned on. The app draws them from the manifest's words and an icon; no add-on code or markup runs or shows in the app's interface. One add-on gets at most 2 buttons per place and 8 in the palette.
18. A press reaches only the add-on that listed the button: the view the button names, opened first, or the add-on's background page. A press for the background page is checked in the main process (the add-on is on, the button is its own, the project and workspace exist) before it is passed on. Buttons never show on orchestrator chats.
19. With `prs:read` an add-on can ask for any pull request of a project by its number, not only the one a workspace is on. With `workspaces:start` it can open a pull request in a workspace: the one already on its branch, or a new one with the branch checked out. That starts no agent.
20. Develop add-on loads only what a folder holds, through the same `claude plugin` commands as Add source; installing still ends at the permissions panel. A single add-on is symlinked into a marketplace Choo Choo keeps (`choo-choo-dev`); another folder can't take a name that is in use, and uninstalling removes only the link. Replacing a source of the same name needs a click.
21. Every add-on read from a folder is watched, on or not. Changes under `node_modules`, `.git` and editor swap files are ignored, and a burst of saves is one reload. Add-ons from git sources are never watched. ([0018](../decisions/0018-add-on-dev-mode-reads-folders-in-place.md))
23. An add-on, each of its views and each button can name an icon ([0032](../decisions/0032-add-ons-pick-their-own-icons.md)): a Lucide icon by name, drawn by the app in the theme's colors, or an image file inside the add-on (.svg, .png, .jpg, .webp, .gif), shown with `<img>` from the add-on's own `choo-addon://` files, so an SVG's scripts never run. A view's icon wins over the add-on's. Where none is given, or it can't be drawn, the add-on mark shows. The sidebar rows (under Automations and under each project), the pane picker, the chip above an add-on page, Settings › Add-ons, the add-on's buttons and its palette entries use it.
22. With `threads:start` an add-on can start a thread in a project with a title and a first message, which the project's orchestrator acts on right away. The thread is made and the message sent as if the person had done it (the project's thread model, its memory, Up next when out of usage), and the thread records the add-on (`Chat.addonId`). The message opens with a line naming the add-on, which the orchestrator reads and the chat shows as a label; the add-on can't leave it out. This is its own permission rather than part of `workspaces:start`: an orchestrator turn can start any number of workspaces, in any of the project's repositories, so it is more than the one agent that permission promises. An add-on that doesn't ask for it is unaffected. A project whose orchestrator the person hid is refused, not unhidden. Add-ons can't send to a thread after that. Showing a thread (`ui.openThread`) needs no permission, like showing a workspace, and starting one doesn't show it.

## Design

- [src/shared/addons.ts](../../src/shared/addons.ts): manifest type and `parseManifest`, the permission catalog, which permission each method needs (`METHOD_PERMISSION`), add-on states, the view CSP, and the message types between a view and the app.
- [src/main/addons.ts](../../src/main/addons.ts): finds add-ons from `claude plugin list --json` (each row's `installPath`) and available ones from each source's `marketplace.json`; safe file resolution for views.
- [src/main/addonApi.ts](../../src/main/addonApi.ts): the host API. `call()` checks the permission, validates with zod, and acts through a small `AddonHost` interface, so it has no Electron imports and is unit-tested.
- [src/main/addonHost.ts](../../src/main/addonHost.ts): registers the `choo-addon://` scheme and serves view files and `/@choo/host.js` with the CSP header; the `addons:*` IPC; grants live in `Settings.addons` (`{ enabled, granted }` per plugin id).
- [src/main/addonClient.ts](../../src/main/addonClient.ts): the script that gives a view `window.choo` over `postMessage`.
- Background pages and tools ([decision 0007](../decisions/0007-add-on-tools-run-in-a-background-page.md)): `addonHost.ts` opens the unseen window, which loads the same renderer bundle with `#addon-background` and renders only `AddonBackgrounds`. `toolsets()` hands each running add-on's tools to `orchestrator.queryOptions`, which builds one in-process MCP server per add-on (`addon-<plugin name>`). A call goes main → background window (`addons:tool`) → the add-on's frame → its handler, and back through `addons:toolResult`.
- Threads: `describe` in addonApi.ts adds `thread` from `owningThread` ([projects.ts](../../src/shared/projects.ts)), the same lookup the sidebar does. `projects.list` and the `threadId` check in `workspaces.start` both use `listedThreads`, so what an add-on can list is what it can start work in; `ownByThread` sets the owner for add-ons and for the orchestrator's `start_workspace`. `threads.start` goes through the same `newThread` and `sendFromPerson` in index.ts as the person's own threads and messages; `addonMessage` adds the line naming the add-on and `stripAddon` takes it off where the app shows the message. That line is in the message, not the system prompt, which stays as it was ([0022](../decisions/0022-orchestrator-prompt-stays-stable.md)). The renderer loads the app's state before it navigates to a chat it doesn't know yet, so a thread can be opened the moment it is made. Moves and renames by the person go through [src/main/projectEdits.ts](../../src/main/projectEdits.ts), which sends `state:changed`; `appEvent` turns that into the `workspaces` event.
- App events for frames (`addons:event`): pull request changes and an add-on's own storage changes go to its pages in both windows; workspace changes go to the background window, which has no app state of its own.
- Pins: `parsePins` and `pinStatus` (shared and `addons.ts`), `addons:pins` and `addons:installPinned`; turned-down recommendations live in `Settings.addonPinsDismissed`.
- Buttons ([decision 0009](../decisions/0009-add-ons-declare-buttons-the-app-draws-them.md)): `parseManifest` checks `actions`; `actionTarget` says where a press goes and `addonActions` which buttons a place shows. `AddonActions` in Addons.tsx draws them in Sidebar, RightPanel and the palette, and `runAddonAction` in the store opens the view and leaves the press in `addonPress` for that view's frame, or calls `addons:action`, which checks the press (`backgroundPress` in addonApi.ts) and sends it to the background window.
- Renderer: `AddonFrame` (the frame and its message bridge) and `AddonPage` in [Addons.tsx](../../src/renderer/src/components/Addons.tsx), [AddonSettings.tsx](../../src/renderer/src/components/AddonSettings.tsx), and slots in Sidebar and RightPanel.
- Developing ([decision 0018](../decisions/0018-add-on-dev-mode-reads-folders-in-place.md)): [src/main/addonDev.ts](../../src/main/addonDev.ts) tells a marketplace from a single add-on, keeps the `choo-choo-dev` marketplace of symlinks, and watches folders. `addonHost.ts` marks add-ons whose plugin is read from a folder (`dev`), keeps a watcher on each, and on a change bumps the add-on's `rev` (frames are keyed on it, so they start over), reads manifests again when one changed, and sends `addons:reloaded`. `addons:develop`, `addons:reload` and `addons:inspect` back the Settings and palette commands.
- Authors: [docs/addon-api.md](../addon-api.md) and the example in [examples/addons](../../examples/addons).

Add-ons are read from the home folder, so they are user-scope plugins. Sources are added, and add-ons installed, with the same `claude plugin` commands as Settings › Plugins.

## Compliance, privacy and security

- Claude access: add-ons can't run Claude or see tokens. They ask the host to start or message workspaces, which use the Agent SDK and the person's own sign-in ([0001](../decisions/0001-official-claude-access-only.md)).
- Third-party sign-in: none in this version. A host method for OAuth comes with the first add-on that needs one ([0003](../decisions/0003-oauth-for-integrations.md)).
- What leaves the machine: nothing, unless an add-on holds a `net:<host>` permission, which the person sees before turning it on. Then its views can send what their other permissions let them read to that host.
- What add-ons can't reach: files outside each project's `.choo-choo/` folder (and those only with a files permission), shell, other add-ons' files and storage, the app window, Claude tokens, integration tokens, settings. A view's frame can only move between its own add-on's pages.
- An add-on's hooks and MCP servers are Claude Code plugin parts and run with the person's permissions, as in the terminal. The permissions panel says so.
- Threads: an add-on with `workspaces:start` can put work in a project thread. When the agent finishes, the thread wakes with the usual automatic update (the workspace's title and state) and may act on it. The permission says so.
- Threads an add-on starts: its message goes to an orchestrator that can start agents with the person's default permissions, and may carry text from elsewhere, such as a ticket. The permission says what the orchestrator can do with it, and the message names the add-on to both the person and the orchestrator.
- Tools: what a tool returns goes into the orchestrator's context, so an add-on with `orchestrator:tools` can influence what the orchestrator does next. The permission says so, the tools are listed before the add-on is turned on, and the orchestrator's prompt says tool answers come from the add-on, not the person. The handler itself can do only what the add-on's permissions allow.
- Pins come from a repository's files, which anyone with push access can change. They only ever produce an offer: the source and the add-on are named, installing takes a click, and the add-on's permissions are shown before it runs.

## Testing

`test/addon-dev.test.ts` covers telling folders apart, the dev marketplace (links, name clashes, unlinking), which changes are ignored, and that a burst of saves is one change. `test/addons.test.ts` covers manifest validation (views, background page, tools), permissions and states, the CSP, finding installed and available add-ons, pins, file serving (traversal, symlinks, dotfiles), the client script including tool handlers, button presses and events, buttons (manifest rules, where a press goes, which buttons a place shows, what the background page is told), and every host API method against a fake host, including which workspaces name a thread, the order and contents of `projects.list`, starting in a thread (ownership, reopening, refusals), and starting a thread (the marked message, every refusal, the limits, the shared cap on running agents). `threads.start` was also run in the built app with a stand-in Claude, from a button in an add-on's page: the thread was made in a project nobody had opened, the orchestrator answered, `ui.openThread` showed it with the add-on's label, and a hidden orchestrator was refused and stayed hidden. `test/project-edits.test.ts` covers the `workspaces` event reaching the background window after a move, after a thread or project rename, and after a project is added or its repositories change. `test/orchestrator.test.ts` covers add-on tools reaching the orchestrator. Its buttons were pressed in the built app in all five places, with the press reaching the right view or the background page, and gone again once the add-on was turned off. The example add-on was run in the real app under Playwright: install from a local source, turn on, all three slots, and probes from inside a view confirming it has no `require`, no `window.api`, no access to the parent window, no outside network, no other add-on's files, no calls beyond its permissions, and no way to send its frame to a web page or another add-on's pages. Background pages, tools and pins were run the same way: a project pinning the example showed its sidebar row and Settings section, Install and Turn on led to the permissions panel, the unseen window came up (and again after a restart, before any view was opened), both tools were called through the same function the orchestrator's tools call, a note written by a tool appeared in the open Notes view, and turning the add-on off closed the window. Not run: a real orchestrator turn calling an add-on tool, which needs a Claude sign-in the test machine doesn't have.

## Rollout

Off until an add-on is installed and turned on. `Settings.addons`, `Workspace.addonId` and `Chat.addonId` are optional, so old saves need no migration.

## Open questions

- Per-repo add-ons: should an add-on be on for chosen projects only? Today it is on for all.
- Should a button be able to change while the app runs (hidden where it doesn't apply, disabled, a count)? Today it is fixed by the manifest.
- Should turning an add-on off also disable its Claude Code plugin parts? Today Settings › Plugins controls those separately.

## Future work

1. Plan board, which lives in its own repo and keeps plans as files under `.choo-choo/plans/` through `choo.files`: editing dependencies by dragging, a kanban view, review findings on cards, a spend cap.
2. More places for add-ons: a tab in the bottom panel beside the terminal, a strip above the composer, badges on sidebar rows.
3. Workspace sources ("New plan from…"), an OAuth host method, a template repo for private add-ons, managed settings for fleets.
