# PRD: Projects

| | |
|---|---|
| Status | Shipped (PR #79), on by default since 2026-11-20 ([0023](../decisions/0023-projects-on-by-default.md)). Automations are their own feature: [automations.md](automations.md) |
| Requested by | Ben, 2026-11-10 |
| Last updated | 2026-12-04 (Add pull request… on projects and threads; Move to on PR rows) |

## Problem

Big pieces of work, such as a milestone or a change across several repos, need more than one conversation. Project groups ([orchestrator PRD](orchestrator.md)) give several repos one orchestrator, but everything happens in a single chat, and the workspaces it starts are mixed in with everything else in the sidebar. Ben wanted something like Claude desktop's projects: one project per big idea, conversations kept apart by topic, and the work underneath it.

## Goals

- One project per goal, over one or more repos.
- You mostly talk to the project's orchestrator chat. It sends each message to the thread it belongs to, or starts a new thread.
- Threads work like Claude desktop project threads: separate conversations, listed in a panel on the right, opened full size.
- Each thread manages its own PRs: it owns the workspaces it starts, sees them through to merge, and gets their updates.
- The sidebar shows the work by who owns it: project › thread › repo › one row per workspace, named by its PR once there is one. Clicking a thread opens it; clicking a row opens that worktree and its Claude session.
- Everything folds: the Projects section, each project, each thread, each repo inside a thread.

## Non-goals

- Automations. They got their own page next to Pull requests, and can send results to a project or a repo; see [automations.md](automations.md).
- Slack-style replies hanging off a message. Threads are whole conversations.
- Hard ownership. A thread can still read, message or archive another thread's workspace when the person asks.

## User experience

Projects are on by default. Settings › Projects › Project threads turns them off. Project groups become projects; nothing is migrated or deleted, and turning it off brings back the old Project groups list.

![Orchestrator chat](../media/projects/orchestrator-chat.png)

- **Sidebar:** a Projects section above the repos. Each project folds. Under it, every thread, newest first (`# Signup flow rework`; clicking one opens it, with a dot while it runs or has unread replies; ⌘-click, right-click › *Open to the side*, or a drag onto the view opens it in a [split pane](split-panels.md)). Under each thread, the repos it has work in, and under each repo that thread's workspaces: `#418 Verify endpoint` once a PR exists, else the workspace's name with a "no PR" tag. Each workspace row's dot shows its PR: grey for a draft (or no PR), green when ready for review, a green check once approved, purple once merged; amber while it needs you and a pulsing green while it runs take precedence. Work no thread owns (started before threads, or its thread was deleted) comes last under *No thread*. Workspaces that belong to a project leave the plain repo list below. A thread with no open work still shows, with no fold arrow, so it can be opened from the sidebar (Ben, 2026-11-13), until it is resolved (below).
- **Pull requests** (Ben, 2026-12-02: "Make PRs attached to a project a first class citizen. have a pull requests thread"): the first row under a project, above its threads, is *Pull requests* with a count. It is for reviewing: it lists the project's work that has a PR (open, merged or closed, until archived) and that no thread owns, such as a colleague's PR opened in the project from a review (Open in project), by repo, using the same rows and sort as under a thread. Those rows move out of *No thread*, which keeps only work without a PR and disappears once empty. PRs a thread started are left out and stay under that thread only (changed 2026-12-03: listing them twice buried the PRs to review). Work under resolved threads is left out, as in the rest of the tree. The row shows once at least one PR has loaded, and it and each repo in it fold.
- **Adding a PR** (Ben, 2026-12-04: "rightclick a thread or project and add an existing PR to it. Either by link (someone elses) or one from repos"): right-click a project or a thread › *Add pull request…*. The dialog takes a pasted GitHub PR link (anyone's; Enter or Add), or lists your open PRs and the ones waiting on your review from the PRs page, the project's repos first, filtered by what you type (Enter picks the first). Picking one reuses the workspace already on that PR, or clones the repo if needed and opens one, without leaving the screen you're on. Added to a thread, the thread owns it (as `take_workspace` does) and gets its updates; added to a project, it shows under *Pull requests*. A resolved thread reopens when a PR is added to it.
- **Moving work** (same request: "how should we handle moving PRs to different threads or projects?"): right-click a work row › *Move to* lists the project's open threads (the current one checked), *No thread*, every other project, and *Out of projects* (back to the plain repo list). Moving to another project leaves it with no thread there. Ownership is the only thing that moves: the branch, worktree and transcript stay as they are. A thread left with nothing open is checked for resolving on its own as usual.
- **Reordering projects** (Ben, 2026-11-16): drag a project row up or down the Projects section; a line shows where it will land. The order is saved and kept after a restart. The same drag dropped on Up next still queues the project.

![Dragging projects into a new order](../media/gifs/reorder-projects.gif)

- **Sorting work:** hovering a thread row with more than one piece of work shows a sort arrow. It orders the work under each of that thread's repos by Newest first (the default), Oldest first, PR number (lowest first, work without a PR last) or Title (the PR title once there is one, as the row shows). The choice applies to every project thread and is saved.
- **Orchestrator chat:** clicking the project opens it. Each message is forwarded to a thread ("Sent to # Signup flow rework", Open thread) or starts one ("New thread # Onboarding dark mode"). Quick status questions are answered there.
- **Threads:** the Threads button in the header opens the list on the right (its x closes it); the Analytics button beside it opens the usage graphs for the chat or thread in view (Analytics opens and closes on its own, apart from a workspace's Details panel, and stays as you left it across threads, workspaces and launches). The list shows the orchestrator chat first, then threads, newest first, each with its last line. New starts an empty thread; it takes its title from its first message. Clicking one opens it in place of the orchestrator chat.

![A thread](../media/projects/thread.png)

- **Owning PRs:** a thread owns the workspaces it starts and their PRs. Its `list_workspaces` shows only those; it can look at the rest with `all`. When the person wants a thread to manage work another thread (or none) owns, the thread calls `take_workspace`, and the row moves under it. The orchestrator chat sends work on an existing PR to the thread that owns it.
- **Updates:** when a workspace finishes, the automatic update goes to the thread that owns it, or to the orchestrator chat if that thread is gone.
- **A project's workspace** shows the project's name and its thread before its repo in the header (`Launch › # Signup flow ›`); clicking the project goes back to the orchestrator chat, clicking the thread opens the thread.

![A PR row opens its workspace](../media/projects/pr-row.png)

- **More repos as the work needs them:** a project isn't fixed to the repos it started with. When docs, code or your messages point at another repo, the orchestrator looks it up (`find_repos`: repos in Choo Choo and GitHub repos you can access). A repo already in Choo Choo is added to the project on its own (`add_repo_to_project`) and the orchestrator says so. A repo you'd have to clone shows an approval card with the orchestrator's reason (`clone_repo`), whatever the chat's permission setting. **Always allow** on that card covers the rest of that chat's clones, including cards already waiting, so a run of repos asks once (Ben, 2026-11-10: "This prompt has been asked like five times now"); approving clones it into the repos folder and adds it. Either way, the repo then shows under the project and workspaces can start in it.
- **Icon and color:** Edit (hover the project) picks an icon from a set of about 50 Lucide icons and one of eleven colors, or the theme accent. It shows in the sidebar, the Threads panel and a workspace's project breadcrumb. Projects that never picked one keep the orchestrator mark.

![Project icons in the sidebar](../media/projects/icons-sidebar.png)

![Icon and color picker](../media/projects/icons-picker.png)

- **Resolving threads** (Ben, 2026-11-16: "it's like the archive state. It's not removed. It's just hidden from your sidebar, so you can have a bit more space"): a finished thread can be resolved. It leaves the sidebar and the Threads panel, with the work under it, and is never deleted. Hover a thread row for the check button, or right-click › Resolve thread; the Threads panel has Resolve on hover too. The project lists them behind "Resolved (N)", most recent first, each with Reopen on hover; the Threads panel has "Show resolved (N)"; ⌘K finds every thread, resolved ones marked. Opening a resolved thread shows a Resolved card under its transcript with Reopen, and sending it a message (yourself, or through the orchestrator chat) reopens it. The thread on screen stays in the sidebar, tagged Resolved, until you move away, so nothing vanishes while you read it.
- **Resolving on their own:** once every workspace a thread started is archived or has a merged or closed PR, it isn't running, and you've read its last reply, the thread resolves itself and says so in its transcript. A thread that never started work (just a conversation) waits for you. After you reopen a thread, it resolves again only once work started after that is done. Settings › Projects › Resolve finished threads turns this off. The orchestrator can also resolve: a thread calls `resolve_thread` when its work is done, and the orchestrator chat resolves or reopens a thread when you ask.

![A resolved thread stays on screen with a Resolved card](../media/projects/resolved-thread.png)

- **Naming threads** (Ben, 2026-11-18: "threads should be able to be renamed or regenerated names… something simple like Sonnet or Haiku"): double-click a thread's title, in the sidebar or the Threads panel, or right-click › Rename…, to type a name (Enter saves, Esc cancels). Right-click › Regenerate name asks Haiku (the same one-shot, no-tools call that names workspaces, `suggestTitleFromChats` in `src/main/naming.ts`) for a 2 to 5 word title from what the thread's conversation is about now; the row shows "Naming…" meanwhile, and a failure shows the reason. The orchestrator chat keeps its name.
- **Wider Threads panel:** drag the Threads panel's left edge to widen it (220 px up to whatever leaves the chat 420 px; double-click resets, dragging far right hides it), saved as `Settings.threadsWidth`. Expand (the ⤢ button in its header) lists threads across the whole pane in place of the chat, with two lines of each thread's last reply, when it started and a Find box; picking a thread, ⤡ or Esc puts the chat back. In a pane too narrow for both (under 640 px, such as half of a split), the panel stays out of the chat's way: the Threads toggle opens it expanded, and picking a thread puts it away.

![Rename and Regenerate name on a thread](../media/projects/thread-rename-menu.png)

![The Threads panel expanded over the pane](../media/projects/threads-expanded.png)

![Resolved threads listed under their project](../media/projects/resolved-list.png)

- **Archiving:** project rows archive like plain workspace rows. Hover a row for the archive button, or right-click it for Open to the side, Reveal in Finder, Copy branch name and Archive workspace. Archived workspaces list under their project behind "Archived (N)", newest first, each with its repo and a Restore button on hover. They no longer show in the plain repo's archived list. Archiving keeps the branch and the transcript and follows "Delete archived workspaces after" in Settings, the same as any workspace.

![Archived list under a project](../media/projects/archived-list.png)

![Right-click menu on a project row](../media/projects/row-menu.png)

Edit project also takes *Other folders*: folders outside the repos (git or not) that the project chat and threads read and a workspace edits when started with one. See [Gemini project chats and the local tool server](gemini-orchestrator.md#user-experience).

## Requirements

1. On by default (`Settings.experimentalProjects`, `true` in `DEFAULT_SETTINGS`; the key keeps its old name so earlier opt-outs still count). Off, everything behaves as before.
2. A project is a `RepoGroup`. Its orchestrator workspace's first non-thread chat is the orchestrator chat; every chat with `thread: true` is a thread.
3. The orchestrator chat has `list_threads` and `send_to_thread` and no `start_workspace`. The app, not Claude, copies what the person wrote that turn (steered messages and images included) into the forwarded message, marked with `[Sent here from the orchestrator chat]`; the orchestrator chat can only add a separate note, which follows as `Note from the orchestrator chat:`. With nothing from the person that turn (an automatic update), the note is required. It then replies in one line.
4. A forwarded message is sent like a message the person typed: steered or queued if the thread is busy.
5. Threads have the full orchestrator tool set plus `take_workspace`. A workspace started in a thread records `threadId`: that thread owns it and its PR, and its updates go there. In a thread, `list_workspaces` returns the thread's own workspaces unless `all` is set, and each entry names its owning thread.
6. Every thread shares the project's memory and can see every workspace in the project. `update_memory` rewrites the whole file, so it refuses a save when the file changed since the chat's turn started (another thread saved, or the person edited it) and returns the current version to merge into. Its prompt tells it to leave other threads' workspaces alone unless the person asks ([decision 0017](../decisions/0017-threads-own-their-prs.md)).
7. New chat on a project orchestrator makes a thread. A thread named "New thread" takes its title from its first message.
8. The sidebar tree lists open workspaces with `orchestratorId` equal to the project, by owning thread (newest thread first, unowned last), then repo, then workspace in the order from `Settings.projectWorkSort` (`newest`, `oldest`, `pr`, `title`; `sortProjectWork` in `src/shared/sidebarOrder.ts`, tested in `test/sidebar-order.test.ts`), newest first when unset. PR numbers come from `getPr`, cached per workspace until the PR watcher reports a change.
9. Fold state lives in `Settings.sidebarCollapsed` with keys `section:projects`, `section:repos` (the Repos list below the projects), `project:<id>`, `project:<id>:thread:<threadId>` and `project:<id>:thread:<threadId>:<repoId>` (`none` for unowned work).
10. A project's orchestrator never clones a repo without the person's OK: `clone_repo` is in `alwaysAskTools`, which asks even when the chat allows everything, until the person picks Always allow for it on a card in that chat. Adding a repo the person already has needs no OK.
11. Resolving sets `Chat.resolved`, `resolvedAt` and `resolvedBy` (`person`, `agent` for `resolve_thread`, `auto`); nothing is deleted. `projectTree` leaves resolved threads and the workspaces they own out of the sidebar, except the thread on screen (`keep`). Reopening clears them; a reopen by the person, or a message from them, sets `reopenedAt`, and an automatic update waking the thread reopens it without one.
12. Self-resolve (`shouldAutoResolve` in `src/shared/projects.ts`, `checkThreadResolve` in `src/main/index.ts`): the thread owns at least one workspace, each is archived or its PR is MERGED or CLOSED (`gh pr view`; no PR or no answer counts as open), it isn't running or unread, it isn't resolved, and when `reopenedAt` is set some owned workspace was created after it. Checked when the PR watcher reports a change on an owned workspace, when one is archived, when a thread's turn ends, when the person reads it, and 20 seconds after launch. Off when `Settings.autoResolveThreads` is false.
13. `resolve_thread` needs no OK (it only hides, and a message brings the thread back). `list_threads` marks resolved threads, and `send_to_thread` to one reports `reopened`.
14. `RepoGroup.icon` is a name from the renderer's icon set and `RepoGroup.color` a `PROJECT_COLORS` id; the main process accepts only short lowercase names, and unknown ones fall back to the default mark.
15. Projects are listed in the order of the stored `groups` array. Dropping a project row before or after another calls `reorderGroups(ids)` (`group:reorder`), which sorts the stored groups with `orderByIds` (`src/shared/sidebarOrder.ts`, as `repo:reorder` does for repos); new projects are added at the end.
16. `setWorkspaceProject(id, groupId, threadId?)` (`ws:setProject`) puts a workspace in a project and, when `threadId` is given, sets its owning thread (`null` for none). The thread must be a thread chat of that project's orchestrator, or the call fails. It reopens a resolved target thread and checks the thread the work left for self-resolve. `groupId` null takes it out of projects. Add pull request… goes through `addPrToProject` and Move to through `moveWorkspace` (`src/renderer/src/store.ts`); a pasted link is shaped by `inboxPr` (`src/shared/prInbox.ts`, tested in `test/pr-inbox.test.ts`).

## Design

- `src/shared/projects.ts`: pure helpers (router chat, threads, update target, owning thread, thread › repo sidebar tree, thread titles, fold keys). Tested in `test/projects.test.ts`.
- `src/main/orchestrator.ts`: `ProjectRole` (router or thread, with list/create/forward). `queryOptions` and `systemPrompt` take it; the router gets `routerTools`, a thread gets `take_workspace` and a thread-scoped `list_workspaces`.
- Repos: `Host.findRepos` and `Host.addRepoToProject` (`src/main/index.ts`, cloning through the same `cloneAndAdd` as Open GitHub project). Added repos join `group.repoIds`, and the orchestrator's chats get them as extra readable folders from the next turn. `alwaysAskTools` is a new `queryOptions` field `agent.ts` honors.
- Icons: `components/ProjectIcon.tsx` (`lucide-react`, ISC; see THIRD_PARTY_NOTICES.md).
- `src/main/index.ts`: `projectRole()` picks the role per chat, `newThread()` makes threads (also from `chat:create`), `noteForOrchestrator` uses `updateTarget`.
- Renderer: `components/Projects.tsx` (sidebar section, thread nodes, PR rows, Threads panel, route chip), `Center.tsx` (Threads button, one chat at a time, project › thread breadcrumb), `ChatView.tsx` (route chip, forwarded-message label), Settings › Projects.

## Compliance, privacy and security

Runs on the Agent SDK with the person's own sign-in like every chat ([decision 0001](../decisions/0001-official-claude-access-only.md)). No new services or sign-ins.

## Testing

`test/projects.test.ts` (including resolved threads and the self-resolve rule), `test/orchestrator.test.ts` (project threads, thread-owned workspaces, `resolve_thread`, project repos). The `reorder-projects` demo scene drags two projects into a new order and, with screenshots on, checks the order after a restart. The `resolve-threads` demo scene (`scripts/demo/record.cjs`) archives a thread's two workspaces and records it resolving, the Resolved list, ⌘K and Reopen. Screenshots above are from the built app with a seeded state and a stand-in `gh`; the sidebar ones predate the thread level and need retaking.

## Future work

- Thread and project views as split-panel panes.
- Rename "project group" everywhere once the flag is on by default.
