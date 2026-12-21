# Writing an add-on

An add-on is a [Claude Code plugin](https://code.claude.com/docs/en/plugins) with one extra file, `choo-choo.addon.json`. The plugin's skills, agents, hooks and MCP servers work as in any Claude Code plugin. The manifest adds views to the Choo Choo app, can give the orchestrator tools, and says what the add-on may do. A working example is in [examples/addons](../examples/addons); the reasons behind the design are in [decision 0006](decisions/0006-add-ons-are-claude-code-plugins.md).

## Layout

```
my-addon/
  .claude-plugin/plugin.json   Claude Code plugin manifest
  choo-choo.addon.json         Choo Choo manifest
  ui/index.html                a view (any path you like)
  ui/background.html           optional: runs unseen while the add-on is on
```

To ship add-ons, put them in a git repo with a `.claude-plugin/marketplace.json` listing them (a Claude Code plugin marketplace). People add that repo under Settings › Add-ons › Add source. A private repo works: Choo Choo fetches it with the person's own git and GitHub access. Add the keyword `choo-choo-addon` to the marketplace entry so the add-on is listed before it is installed even when its source is another repo.

## The manifest

```json
{
  "apiVersion": 1,
  "name": "Workspace board",
  "description": "Every workspace as a card.",
  "icon": "square-kanban",
  "permissions": ["repos:read", "workspaces:read", "workspaces:start", "storage"],
  "views": [
    { "id": "board", "slot": "app", "title": "Board", "entry": "ui/board.html" },
    { "id": "repo-board", "slot": "repo", "title": "Board", "entry": "ui/board.html", "icon": "ui/icon.svg" },
    { "id": "notes", "slot": "workspace", "title": "Notes", "entry": "ui/notes.html" }
  ]
}
```

| Field | Meaning |
|---|---|
| `apiVersion` | The host API version you wrote against. `1` today. A newer number than the app knows is refused with "Needs a newer Choo Choo". |
| `name`, `description` | Shown in Settings. Default to the plugin's. |
| `icon` | Optional. Your add-on's icon, drawn in place of the add-on mark wherever the app shows your add-on or its views: the sidebar rows, the pane picker, the chip above a view, Settings. See [Icons](#icons). |
| `permissions` | What your views may do. People see this list, in plain words, before they turn the add-on on. Ask for more in a later version and the add-on pauses until they review it. |
| `views` | Up to 8. `id`: lowercase letters, digits, dashes. `title`: at most 40 characters. `entry`: an `.html` file inside the add-on. `icon`: optional, the view's own icon when it shouldn't use the add-on's. |
| `background` | Optional. An `.html` file that runs, unseen, for as long as the add-on is on. See [The background page](#the-background-page). |
| `tools` | Optional, up to 24. Tools for the orchestrator. See [Tools for the orchestrator](#tools-for-the-orchestrator). |
| `actions` | Optional, up to 16. Buttons in the app. See [Buttons in the app](#buttons-in-the-app). |

Slots:

| `slot` | Where it shows | `choo.context` has |
|---|---|---|
| `app` | The sidebar's top list, below Search. Opens in the center. | `viewId` |
| `repo` | Under each project, above its workspaces. Opens in the center. | `viewId`, `repoId` |
| `workspace` | A tab in the right panel beside each workspace. | `viewId`, `repoId`, `workspaceId` |

If the manifest has any problem the add-on isn't loaded, and Settings › Add-ons lists every problem.

## The sandbox

A view is a web page in a sandboxed frame. It has no Node, can't see the app window, has no `localStorage` or cookies (use `choo.store`), can't open windows, and can only load its own files, plus `https://` hosts named in `net:<host>` permissions. Inline scripts and styles are allowed. Dotfiles in your add-on are never served. Links and `location` changes work between your own pages only: the frame can't go to a web page or another add-on's pages.

Load the client first:

```html
<script src="/@choo/host.js"></script>
<script>
  choo.ready.then(async () => {
    const list = await choo.workspaces.list({ repoId: choo.context.repoId })
    choo.on('workspaces', () => { /* something changed: list again */ })
  })
</script>
```

`choo.ready` resolves once the app has sent your context and theme. Every method returns a promise, and rejects with a readable message when the permission is missing, an argument is wrong, or the app refuses.

## The background page

Views only run while they're on screen. For work that should carry on regardless (move a plan forward when a pull request merges, notify when something finishes), name a page in `background`:

```json
{ "apiVersion": 1, "permissions": ["workspaces:read", "notify"], "background": "ui/background.html" }
```

It is a page like any view: same sandbox, same `window.choo`, same permissions. Nobody sees it. It starts with the app (or when the add-on is turned on) and stops when the add-on is turned off. Its `choo.context` is `{ viewId: "@background" }`. A new version of the add-on restarts it, so keep anything that must survive in `choo.store`.

The background page and the views don't talk to each other directly. They share `choo.store`: one writes, the others hear `choo.on('store', (e) => …)` with the key that changed, and read it.

## Tools for the orchestrator

An add-on can give the [orchestrator](prd/orchestrator.md) tools. List them in the manifest and answer them in the background page:

```json
{
  "apiVersion": 1,
  "permissions": ["workspaces:read", "storage", "orchestrator:tools"],
  "background": "ui/background.html",
  "tools": [
    { "name": "board_summary", "description": "List this project's workspaces with the note kept on each.", "readOnly": true },
    {
      "name": "set_note",
      "description": "Write the note on a workspace.",
      "input": { "type": "object", "properties": { "workspace_id": { "type": "string" }, "note": { "type": "string" } }, "required": ["workspace_id", "note"] }
    }
  ]
}
```

```html
<script src="/@choo/host.js"></script>
<script>
  choo.tools.handle('set_note', async ({ workspace_id, note }, ctx) => {
    // ctx.repoIds: the projects of the orchestrator that is asking.
    await choo.store.set(`notes:${workspace_id}`, note)
    return 'Saved.'
  })
</script>
```

| Field | Meaning |
|---|---|
| `name` | Lowercase letters, digits and underscores, starting with a letter. The orchestrator sees it as `mcp__addon-<plugin name>__<name>`. |
| `description` | What the orchestrator reads to decide when to call it. At most 1000 characters. |
| `input` | A JSON Schema with `"type": "object"`, at most 8 KB. Arguments are checked against it before your handler runs. Leave it out for a tool with no arguments. |
| `readOnly` | `true` if the tool changes nothing. Read-only tools run without asking the person; others follow the orchestrator chat's permission setting. |

Tools need a `background` page and the `orchestrator:tools` permission. People see the tool names and descriptions before they turn the add-on on.

A handler gets the arguments and `{ repoIds }`, and can use everything `window.choo` gives the add-on. What it returns is the tool's answer: a string as it is, anything else as JSON, cut at 100,000 characters. What it throws is shown to the orchestrator as the tool's error. It has five minutes to answer.

## Buttons in the app

An add-on can put buttons in the app's own interface: at the top of a workspace beside its pull request button, on rows in the sidebar, and in the ⌘K palette. You list them in the manifest; the app draws them. Your code never runs in the app's interface, so a button is a title, an icon, and a place:

```json
{
  "apiVersion": 1,
  "permissions": ["workspaces:read", "storage", "ui:buttons"],
  "views": [
    { "id": "plans", "slot": "repo", "title": "Plans", "entry": "ui/board.html" },
    { "id": "notes", "slot": "workspace", "title": "Notes", "entry": "ui/notes.html" }
  ],
  "background": "ui/background.html",
  "actions": [
    { "id": "import", "title": "Import a plan", "icon": "import", "place": "view-row", "view": "plans" },
    { "id": "note", "title": "Write a note", "icon": "comment", "place": "workspace-row", "view": "notes" },
    { "id": "looked", "title": "Note that you looked at this", "icon": "check", "place": "workspace-header" }
  ]
}
```

| Field | Meaning |
|---|---|
| `id` | Lowercase letters, digits, dashes. Unique in the add-on. |
| `title` | The tooltip, and the button's name in the palette. At most 40 characters. The app adds "(your add-on's name add-on)". |
| `icon` | One of the app's own: `plus`, `import`, `refresh`, `search`, `play`, `check`, `branch`, `pr`, `file`, `folder`, `chart`, `comment`, `eye`, `tool`. Or any other icon, as in [Icons](#icons). |
| `place` | Where it shows. See below. |
| `view` | Optional. The id of one of your views. A press opens that view, then tells it. Without `view`, the press goes to your background page. |

| `place` | Where it shows | A press comes with |
|---|---|---|
| `workspace-header` | At the top of a workspace's right panel, beside Review and the pull request button. | `repoId`, `workspaceId` |
| `workspace-row` | On each workspace's row in the sidebar, when the pointer is over it. | `repoId`, `workspaceId` |
| `project-row` | On each project's row in the sidebar, when the pointer is over it. | `repoId` |
| `view-row` | On the sidebar row of the view named in `view`, always visible. The view must be in the `app` or `repo` slot. | `repoId` for a `repo` view |
| `palette` | In the ⌘K palette, under Add-ons. | `repoId` and `workspaceId` of the open workspace, when there is one |

Answer a press with `choo.actions.handle`, in the view the button opens or in the background page:

```html
<script src="/@choo/host.js"></script>
<script>
  // In ui/board.html. A press that opened the view is passed on too, even if it came before this line ran.
  choo.actions.handle('import', ({ place, repoId }) => showImportForm())
</script>
```

```html
<script>
  // In ui/background.html: a button with no view. Nothing is shown unless you show it.
  choo.actions.handle('looked', async ({ workspaceId }) => {
    await choo.store.set(`looked:${workspaceId}`, Date.now())
  })
</script>
```

Rules the app keeps:

- Buttons need the `ui:buttons` permission. People see each button's title and place before they turn the add-on on.
- At most 2 buttons per place, 8 in the palette. Other add-ons share the same places.
- A button that opens a `repo` view only shows where there is a project, and one that opens a `workspace` view only where there is a workspace. A `project-row` button can't open a `workspace` view.
- A button without `view` needs a `background` page.
- Buttons never show on orchestrator chats or archived workspaces.
- A button can't be hidden, disabled or renamed while the app runs, and it can't carry a count. If a press makes no sense where it happened, say so with `choo.ui.notify` or in the view you open.

## Icons

The add-on, each view and each button can have an icon. An icon is one of:

- **A Lucide icon name**, like `rocket`, `calendar-check` or `square-kanban`. Any icon on [lucide.dev/icons](https://lucide.dev/icons) works, by the name shown there. The app draws it in the theme's colors, like its own icons. Pick this unless you need your logo.
- **An image inside your add-on**, like `ui/icon.svg`: an `.svg`, `.png`, `.jpg`, `.webp` or `.gif` path relative to the add-on folder, with no `..`. It's shown as it is, at 12 to 15 pixels square, so it doesn't follow the theme: draw it to read on both light and dark backgrounds, and use an SVG or a PNG at least 32 pixels square so it stays sharp. It's loaded like your views' files, never with script.
- **One of the app's own button icons** (`plus`, `import`, …), which look exactly like the app's.

A view without `icon` uses the add-on's; an add-on without one gets the add-on mark. A name Lucide doesn't have, or an image that won't load, falls back to the add-on mark, so check your icons with Develop add-on…. Icons are only pictures: the tooltip still names your add-on.

## Theme

The client sets CSS variables on `<html>` and keeps them current: `--choo-bg`, `--choo-panel`, `--choo-sidebar`, `--choo-raised`, `--choo-hover`, `--choo-line`, `--choo-fg`, `--choo-muted`, `--choo-faint`, `--choo-add`, `--choo-del`, `--choo-code`, `--choo-accent`, `--choo-font-sans`, `--choo-font-mono`. It also sets `color-scheme` and `data-choo-theme="dark|light"`. The same values are in `choo.theme` and `choo.dark`; `choo.on('theme', cb)` fires when they change.

## Host API v1

| Method | Permission | What it does |
|---|---|---|
| `choo.app.info()` | none | `{ apiVersion, appVersion, addon: { id, name, permissions } }` |
| `choo.repos.list()` | `repos:read` | Repositories: `{ id, name, defaultBranch }`. Where this page says `repoId`, it means one of these ids. |
| `choo.projects.list()` | `projects:read` | The sidebar's projects, in its order: `{ id, name, repos: [{ id, name, defaultBranch }], threads: [{ id, title, resolved }] }`. See [Projects and threads](#projects-and-threads). |
| `choo.threads.start({ projectId, title, message })` | `threads:start` | Opens a new thread in a project and sends `message` as its first message, so the project's orchestrator starts on it. Returns `{ threadId, projectId, title }` right away. See [Starting a thread](#starting-a-thread). |
| `choo.workspaces.list({ repoId? })` | `workspaces:read` | Live workspaces: `{ id, repoId, title, branch, status, unread, orchestrated, startedBy?, thread?, createdAt, lastMessage }`. `status` is `running`, `needs-approval`, `in-cloud`, `error` or `idle`. `startedBy` is the add-on id that started it. `thread` is the project thread that owns it: `{ id, title, project }`, with the thread's name as the sidebar shows it and its project's name. See [Projects and threads](#projects-and-threads). |
| `choo.workspaces.read(workspaceId, { last? })` | `chat:read` | `{ workspace, entries }`: the last `last` (default 40, max 200) transcript entries, each `{ kind, text, ts, ok? }` with kind `user`, `assistant`, `tool`, `note`, `error` or `turn-end`. |
| `choo.workspaces.start({ repoId, task, title?, model?, planFirst?, threadId? })` | `workspaces:start` | Creates a worktree, branch and agent, and sends it `task`. Returns the workspace right away; the agent works in the background. At most 8 of your workspaces and threads can be running at once. With `threadId`, the workspace belongs to that project thread. See [Starting work in a thread](#starting-work-in-a-thread). |
| `choo.workspaces.message(workspaceId, message)` | `workspaces:message` | Sends a follow-up. Fails while the agent is running. |
| `choo.workspaces.stop(workspaceId)` | `workspaces:stop` | Stops the workspace's running agents. |
| `choo.workspaces.forPr(repoId, number)` | `workspaces:start` | The workspace on that pull request's branch. If there is none, one is made with the branch checked out. Starts no agent. Show it with `choo.ui.openWorkspace`. |
| `choo.prs.status(workspaceId)` | `prs:read` | The pull request of a workspace's branch: `{ pr: { number, url, state, isDraft, title, reviewDecision, mergeState, branch } \| null, checks: { total, passed, pending, failed: [{ name, link }] } }` |
| `choo.prs.get(repoId, number)` | `prs:read` | The same, for any pull request of the project by its number, whether or not a workspace is on it. `choo.on('prs')` only reports workspaces' pull requests, so ask again when you need this one fresh, and not more than every minute or two. |
| `choo.files.list(repoId, dir?, { workspaceId? })` | `files:read` | Text files in the project's `.choo-choo/` folder (main checkout), up to 500: `{ path, size, modified }`, with `path` relative to `.choo-choo/`. With `workspaceId`, the `.choo-choo/` folder in that workspace's worktree instead. |
| `choo.files.read(repoId, path, { workspaceId? })` | `files:read` | `{ content, modified }`, or `null` when there is no such file. With `workspaceId`, the file an agent left in its own worktree. Writing always goes to the main checkout, so this is how an add-on brings such a file over. |
| `choo.files.write(repoId, path, content)` / `delete(repoId, path)` | `files:write` | Creates, replaces or deletes a file under `.choo-choo/`. Only `.md`, `.json`, `.txt`, `.yaml` and `.yml`, at most 1 MB, no dotfiles, and never through a symlink. The change is an ordinary uncommitted edit in the project. |
| `choo.store.get(key)` / `set(key, value)` / `delete(key)` / `keys()` | `storage` | Your add-on's own JSON storage on this Mac, 1 MB in total. |
| `choo.actions.handle(id, fn)` | none | Answers presses of the button `id` from the manifest's `actions`: `fn({ place, repoId?, workspaceId? })`. See [Buttons in the app](#buttons-in-the-app). |
| `choo.ui.openWorkspace(workspaceId, { beside? })` | none | Shows the workspace in the app. From a page, `{ beside: true }` opens it in a pane next to the page instead of replacing the page (up to three stacked panes, then the last is reused). |
| `choo.ui.openThread(threadId, { beside? })` | none | Shows a project thread in the app, open or resolved. `beside` works as for `openWorkspace`. |
| `choo.ui.openArtifact(url, { beside? })` | `artifacts:open` | Shows a Claude artifact (a `https://claude.ai/artifact/…`, `/public/artifacts/…` or `/code/artifact/…` link) live in the app, signed in with the person's own claude.ai account in Choo Choo. From a page, `{ beside: true }` opens it in a pane next to the page, like `openWorkspace`. Your add-on never sees the page or the sign-in: this only opens the link. Anything that isn't an artifact link is refused. |
| `choo.ui.notify(title, body?, workspaceId?)` | `notify` | A system notification, prefixed with your add-on's name. Respects the person's notification setting. |
| `net:<host>` | (a permission, not a method) | Lets views `fetch` and load images from `https://<host>`. `*.example.com` covers subdomains. |

| `orchestrator:tools` | (a permission, not a method) | Lets the add-on list `tools` for the orchestrator. |
| `ui:buttons` | (a permission, not a method) | Lets the add-on list `actions`: buttons in the app. |

Events, each returning a function that stops listening:

| Event | Fires when | Data |
|---|---|---|
| `choo.on('workspaces', cb)` | A workspace or a chat's status changes, a workspace moves to another thread or project, a project or thread is added, renamed or deleted, a thread is resolved or reopened, or a project's repositories or the order of projects change. Call `workspaces.list` or `projects.list` again, whichever you use. It says nothing about what changed and needs no permission. | none |
| `choo.on('prs', cb)` | A workspace's pull request or its checks changed. Needs `prs:read`. | `{ workspaceId }` |
| `choo.on('store', cb)` | Your add-on's storage changed, from any of its pages or tools. | `{ key }` |
| `choo.on('theme', cb)` | Colors or fonts changed. | `{ theme, dark }` |

Archived workspaces are never visible to add-ons. Neither are orchestrator chats. Of a project's threads an add-on can see names only: with `projects:read`, the id, title and resolved state of each; with `workspaces:read`, the id, title and project name of the thread that owns a live workspace. It can't read a thread's messages or status. The one message it can send is the first one of a thread it starts, with `threads:start`.

### Projects and threads

A project is a group in the sidebar that has threads and one or more repositories. A repository can be in several projects, or in none. `choo.projects.list()` returns them all:

```js
const projects = await choo.projects.list()
// [{
//   id: '…', name: 'Launch v2',
//   repos: [{ id: '…', name: 'web', defaultBranch: 'main' }],
//   threads: [{ id: '…', title: 'Onboarding', resolved: false }, { id: '…', title: 'Research', resolved: true }]
// }]
```

- `repos[].id` is the same id `choo.repos.list()` returns and `repoId` takes. Repositories the person has hidden are left out, as in `repos.list`, so `repos` can be empty.
- `threads` has the open ones as the sidebar orders them (newest first), then the resolved ones (last resolved first). Deleted threads are gone, and the project's orchestrator chat is not a thread. A project nobody has opened yet has none.
- `choo.on('workspaces')` fires when any of this changes. There is no separate event for projects.

#### Starting a thread

Give a project something to work on, and let its orchestrator decide which workspaces it takes:

```js
const { threadId } = await choo.threads.start({
  projectId: project.id,
  title: 'Signup form',
  message: 'Build the signup form from this ticket: …'
})
await choo.ui.openThread(threadId) // optional: starting a thread doesn't show it
```

The thread is like one the person makes in the sidebar: same project, same model, same memory. The orchestrator starts on the message right away and can start workspaces with the person's default permissions. `threadId` is the id `projects.list` shows, and `workspaces.start` takes it too.

- The person sees the message in the thread under "Sent by the add-on <your add-on's name> on your behalf". The orchestrator reads the same thing in a first line the app adds. You can't turn this off.
- `title` is 1 to 80 characters, put on one line. `message` is 1 to 100,000 characters. Spaces around both are removed before they are measured. A thread titled exactly "New thread" is named after its message instead.
- When the person is out of usage, the message waits in Up next and is sent when the window resets. The call still succeeds.
- At most 8 of your threads and workspaces can be running at once. A thread whose message is still waiting counts. Workspaces the orchestrator starts don't.
- You can't send a second message to a thread. Put everything in the first one.

It rejects with one of these, and makes nothing:

| Error | When |
|---|---|
| `No project <projectId>. It may have been deleted.` | `projects.list()` has no such project. A repository's id is not a project's. |
| `This project's orchestrator is hidden, so it has no threads. Click the project in the sidebar to bring it back.` | The person chose Hide orchestrator on the project. A project nobody has opened yet is fine. |
| `This project has no repositories. Add one to it first.` | Every repository was removed from Choo Choo. |
| `Projects are turned off, so there are no threads. They can be turned on in Settings › Projects.` | The person turned projects off. |
| `threads.start: title is empty`, `threads.start: message is empty` | Nothing but spaces counts as empty. |
| `threads.start: title is longer than 80 characters`, `threads.start: message is longer than 100,000 characters` | |
| `threads.start: title must be text`, `threads.start: message must be text` | Missing, or not a string. |
| `<your add-on's name> already has <n> agents running. Wait for one to finish.` | You are at the limit of 8. |
| `This add-on doesn't have the "threads:start" permission, which threads.start needs. Add it to permissions in choo-choo.addon.json.` | |

`ui.openThread` rejects with `No thread <threadId>. It may have been deleted.` for anything `projects.list()` doesn't show as a thread.

#### Starting work in a thread

Pass a thread's id to start a workspace there:

```js
await choo.workspaces.start({ repoId: project.repos[0].id, threadId: project.threads[0].id, task: 'Add the signup form' })
```

The thread owns the workspace as if it had started it: it shows under the thread in the sidebar, and the thread gets an update when the agent finishes and may act on it. So, unlike a start without `threadId`:

- `orchestrated` is `true` on the workspace.
- It runs on the project's model for workspaces, unless you pass `model`.
- With usage savings on (the default), the app adds a request for a short handoff report to the end of your `task`.
- A resolved thread is reopened, since resolved threads hide their work.

It rejects, and makes nothing, when there is no such thread (`No thread …`) or when the repository isn't one `projects.list()` shows for that thread's project (`Repository … isn't in the project …`). `threadId` needs no permission besides `workspaces:start`.

#### The thread of a workspace

Every method that returns a workspace (`list`, `start`, `forPr`, and `workspace` in `read`) gives it the same optional `thread`, when the add-on holds `workspaces:read`:

```js
const { thread } = workspace // { id: '…', title: 'Onboarding', project: 'Launch v2' } or undefined
```

- It is missing when no thread owns the workspace, when its thread or project was deleted, without `workspaces:read`, and in versions of Choo Choo from before the field existed. Treat all of these as "no thread".
- Keep the `id` if you need to remember a thread. Titles and project names change; `choo.on('workspaces')` fires when they do.
- A resolved thread is still named here, as long as it owns a live workspace. For threads without one, use `projects.list`.

## Showing a Claude artifact

A team may already keep a picture of its work as a claude.ai artifact, such as a milestone's tickets and what blocks what. Your page can open it beside itself, live and signed in as the person looking:

```html
<button id="visual">Open the visual plan</button>
<script>
  // The link could come from your plan file or choo.store.
  document.getElementById('visual').onclick = () => choo.ui.openArtifact('https://claude.ai/artifact/AbCdEf123', { beside: true })
</script>
```

It needs the `artifacts:open` permission. The artifact runs in claude.ai's own page in a separate, locked-down pane: your add-on can't read it, script it or pass it data, and it can't reach your add-on. Anyone who can't open the artifact on claude.ai can't open it here either.

## Asking a team to use your add-on

A project can name the add-ons its team should have in the `choo-choo.json` at its root, next to its scripts:

```json
{
  "addons": {
    "sources": ["acme/choo-addons"],
    "required": ["plan-board@acme-addons"],
    "recommended": ["release-notes@acme-addons"]
  }
}
```

`sources` are `owner/repo` or git URLs (not folders). `required` and `recommended` are plugin ids, `name@source`, where the source's name is the `name` in its `marketplace.json`. Someone who has the project in Choo Choo sees "Set up Plan board" under it, and Settings › Add-ons lists what the project asks for with Install and Turn on buttons. Nothing is added or installed without a click, and turning an add-on on still shows its permissions. A recommended add-on can be turned down with "Not now"; a required one keeps its reminder.

## Trying yours

1. Settings › Add-ons › **Develop add-on…**: pick your add-on's folder, or the root of a marketplace repo holding several. A single add-on needs no `marketplace.json`; Choo Choo puts it in a marketplace of its own called `choo-choo-dev`.
2. Turn it on. It shows a **Dev** badge.
3. Edit and save. Choo Choo reads the add-on straight from the folder and watches it: a save reloads its open views and restarts its background page, and a save of `choo-choo.addon.json` reads the manifest again. If the manifest is broken, or asks for new permissions, the app says so and the add-on pauses until it's fixed or reviewed.

**Reload** and **Inspect** sit on a dev add-on's row in Settings, and the ⌘K palette has "Reload <add-on>" and "Inspect <add-on>". Inspect opens DevTools for the app window, where views run as frames (pick the frame in the console's context menu), and a DevTools window for the background page. Your Claude Code parts (skills, commands, hooks) load from the folder too, in new sessions.

A reload starts the add-on's frames over, so a view loses whatever it kept in memory. Keep what should survive in `choo.store`. If your add-on has a build step, run its watcher (for example `vite build --watch`) into the folder your manifest points at; each rebuild is a save.

If the folder's marketplace is already added from GitHub, Choo Choo offers to swap that source for the folder. The ids stay the same, so your permissions and the add-on's data carry over. To go back, remove the source and add the repo again.

Without Develop add-on, Add source also takes a folder path, and add-ons from a folder are watched the same way. With a git repo as the source, push your change and update the plugin (`claude plugin update <name>@<source>`).

## Compatibility

Within `apiVersion: 1`, methods and permissions are only added, never changed or removed. Check `choo.apiVersion` or `choo.app.info()` if you use something newer than 1.0.

A version of Choo Choo from before a permission existed doesn't load a manifest that lists it ("Unknown permission"). An add-on that asks for `projects:read` or `threads:start` therefore needs a version that has it.
