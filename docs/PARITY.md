# Choo Choo: Conductor parity plan

Goal: a Mac desktop app that replaces Conductor 1:1. Run many Claude Code agents in parallel, each in its own git worktree, and review and ship their work from one window. Deviations come after parity.

## Stack

| Layer | Choice | Why |
|---|---|---|
| Shell | Electron + electron-vite | Mature on macOS, Node in the main process for git, ptys and the agent SDK |
| UI | React 19, TypeScript, Tailwind v4, Zustand | Fast to build a dense, keyboard-driven UI |
| Agent | `@anthropic-ai/claude-agent-sdk` | Same engine as Claude Code: tools, permissions, resume, slash commands |
| Terminal | xterm.js + node-pty | Real shells for Setup/Run/Terminal tabs |
| Git | `git` CLI (worktrees) + `gh` CLI | Matches what users already have authed |
| Storage | JSON in `~/Library/Application Support/Choo Choo` | No native DB dependency |
| Packaging | electron-builder (dmg, arm64 + x64) | Signed and notarized (Developer ID) |

Worktrees live at `~/choo-choo/workspaces/<repo>/<city-name>`, like Conductor's `~/conductor/workspaces/<repo>/<city>`.

## Feature checklist

✅ built · 🟡 partial · ⬜ not yet

### Window and navigation
- ✅ Three-pane layout: sidebar, chat, right panel; collapsible sidebar (⌘B), right panel (Analytics / Details toggle in the title bar, x in its header, ⌘⌥B; Analytics and Details each remember whether they're open), bottom panel (⌘J)
- ✅ Resizable sidebar and right panel: drag the inner edge (width shown, double-click resets, drag far past the minimum to hide), widths remembered; Expand (⤢, ⌘⇧E) lets the right panel take over the chat area, Esc puts it back (choo-choo addition, [PRD](prd/resizable-panels.md))
- ✅ Breadcrumb header: repo › branch, workspace menu (Reveal in Finder, copy path/branch, copy the active chat's `claude --resume` command, archive)
- ✅ Back/forward between workspaces
- ✅ Split panels (beyond Conductor): workspaces and add-on pages side by side, chats/diffs/files/terminals split inside a workspace pane, drag to split, saved layouts; files open on the file side, file tabs drag between groups and have a right-click menu (close others, to the right, all), and Unsplit buttons on a split pane's tabs and on the bar above split panes ([PRD](prd/split-panels.md))
- ✅ Home view with recent workspaces: Pick up where you left off lists your recent project threads and workspaces with their last message, status and PR; an opt-in row lists Slack threads and Notion pages that mention you, each with Start workspace and Open in project (choo-choo addition, [PRD](prd/home-recent.md))
- ✅ Command palette (⌘K) with All / Workspaces / Projects / Actions / Settings tabs; recent workspaces include archived ones (dimmed, accent bar, opening restores)
- ✅ File picker (⌘P) and search in files (⌘⇧F)
- ✅ Sidebar hover: archive button and preview card (branch, diff size, status, title, latest message, Create PR, last active)
- ✅ Archived worktrees kept in ~/choo-choo/archive with uncommitted files; deleted after a retention period (Settings, default 30 days); optionally their merged or pushed branches too, freeing the name
- ✅ Settings (⌘,): default model/effort, branch prefix, API key, notifications. Sections are listed down the left side (General, Appearance, Projects, Agents, Prompts, MCP, Plugins, Add-ons, Integrations, Updates, Telemetry), like the add-ons mockup, since there are too many for tabs along the top. A search box above the sections (⌘F) finds any setting by its label, hint or other words, and Enter opens its section with the row highlighted (choo-choo addition, [PRD](prd/settings-search.md))
- ⬜ Onboarding, help menu, update notices

### Workspaces sidebar
- ✅ "My workspaces" repo list; add a local repo or clone from URL
- ✅ "+" per repo creates a workspace: a git worktree at `~/choo-choo/workspaces/<repo>/<city>` on `<prefix>/<city>`
- ✅ New workspace from a PR: the source picker lists open PRs, then the 20 most recently merged (tagged "merged"), so landed work can be picked up again. A merged PR whose branch was deleted on GitHub is checked out from its `pull/<n>/head` ref (choo-choo addition)
- ✅ Base branch per repo: the new-workspace screen has a "Starts a new branch from" dropdown (detected from `origin/HEAD` at first; the choice is remembered and PRs target it)
- ✅ Diff stats (+N -M), running spinner, unread dot
- ✅ Hide repositories, "Show hidden repositories"
- ✅ Archive workspace (runs archive script, removes worktree, keeps branch)
- ✅ First prompt names the workspace and renames its unpushed branch
- ✅ Restore archived workspaces (sidebar "Archived" list per repo)
- ✅ After a PR merges: Continue / Archive / Archive and reflect. Reflect has an agent review the chats for friction and suggest CLAUDE.md, rules, skills and hook changes, shown as an editable diff; accepted ones go out as a PR from a new workspace (choo-choo addition)
- ✅ Drag to reorder repos
- ✅ Drag to reorder workspaces (Sort by > Manual)
- ✅ Right-click a workspace: Rename…, Regenerate name from the chat, Reveal in Finder, Copy branch name, Archive
- ✅ Right-click the Orchestrator row or an add-on row (such as Plans) > Hide from sidebar; bring rows back from the project's ⋯ menu or View options > Hidden rows (choo-choo addition)
- ✅ Click a project's icon to collapse it to one row (shows a workspace count and a dot when something inside is unread or needs you); click again to expand (choo-choo addition)

### Chat
- ✅ Chat tabs per workspace, ⌘T / ⌘W
- ✅ Model picker (Opus / Fable / Sonnet / Haiku) and effort (Low / Medium / High / Extra high / Max). Switching models mid-chat draws a "Switched to model X" rule, confirmed with the model Claude Code reports on the next turn
- ✅ Streaming replies with markdown, collapsible tool calls, cost and duration
- ✅ Copying from a reply puts clean HTML on the clipboard, so pastes into Notion or Docs keep tables, headings, lists, links and code without the app's theme; Copy for Slack (⌥⌘C or right-click) turns tables into code blocks and headings into bold lines; file links open on GitHub after pasting; right-click a link to Open or Copy Link (choo-choo addition, [PRD](prd/rich-copy.md))
- ✅ GitHub link previews: GitHub links in a reply or in your own message show as short pills (`repo#12` with a state dot, `repo@abc1234`, `file.ts:10-20`), and hovering any GitHub link for 400 ms opens a 320 px card with the PR's state, checks, review and size, an issue's labels and assignees, a commit's message, or a file's linked lines; Open in Choo Choo (goes to the workspace that already holds the PR or issue, by PR number, branch or stack layer, else opens one), GitHub and Copy in the card; Settings › General switch (choo-choo addition, [PRD](prd/link-previews.md))
- ✅ Spelling in text fields: right-click a red-underlined word in the composer or any input for the system dictionary's suggestions and Learn Spelling, followed by Undo, Redo, Cut, Copy, Paste and Select All (no model involved; [PRD](prd/rich-copy.md))
- ✅ Compact chat format (Settings › Appearance): each stretch of tool calls folds into one collapsed Working row
- ✅ Custom theme (Settings › Appearance): build your own in a palette docked beside the app, with a color picker per token, starting from any theme; light or dark follows the background (choo-choo addition, [PRD](prd/appearance.md))
- ✅ Code blocks in your own messages: text between ``` fences shows as a monospace block that keeps its spacing. While the cursor is inside an open fence the composer turns monospace and Enter adds a line; closing the fence or ⌘Enter sends.
- ✅ Live Markdown in the message box: `inline code` (once the closing backtick is in), bold, italic, strikethrough, links, code blocks, lists, quotes and headings format as you type, and your sent message looks the same. Syntax characters hide until the caret is inside them; the text sent stays plain Markdown. ⇧Enter continues a list; ⌘B, ⌘I and ⌘E wrap the selection (choo-choo addition, [PRD](prd/live-markdown.md))
- ✅ Stop (button or Esc). It shows Stopping… at once, ends with a "Stopped by you" marker, and if Claude Code doesn't respond within a few seconds it is force stopped with everything it started; press Stop again to force it sooner. Queued messages go back to the message box, and nothing restarts a stopped chat on its own (choo-choo addition, [PRD](prd/stop.md))
- ✅ Live status while Claude works: the line under a running chat names the current step and how long it has run ("Waiting on run 48213 · 14m" for CI polling loops and watches, "Compacting" while the conversation is compacted), and Check in, `/btw <question>` or a mid-turn "how's it going?" gets a short answer from the chat so far without interrupting the turn (choo-choo addition, [PRD](prd/check-in.md))
- ✅ Send while Claude works: Steer (default, folded in at the next step) or Queue (sent after), set in Settings > General
- ✅ `/clear` folds the messages before it behind a "Context cleared" divider, with Show earlier messages
- ✅ @mention file autocomplete, /command autocomplete (built-ins, project and user commands, skills)
- ✅ Attach images and any other file (paste, drop or pick); other files go to the agent as paths it reads ([PRD](prd/file-attachments.md)); add folders for the agent
- ✅ Plan mode (⇧Tab) with "Approve and build"
- ✅ Plan document (choo-choo addition): Plan doc opens the chat's plan file as a tab that updates while Claude writes it, can be edited (Claude re-reads it on Approve), takes comments on individual sections that go to Claude in one message, and compares the versions Claude presented. Project threads can write plan files, and a plan card with no plan shows the one the agent wrote in the chat. See [PRD](prd/plan-document.md).
- ✅ Next unread (button and ⌘⇧U)
- ✅ Chat outline and jump to latest: a tick per message you wrote on the chat's right edge that opens a list on hover, scrolls to each one and marks where you are, and a down arrow at the bottom whenever you've scrolled up (choo-choo addition, [PRD](prd/chat-outline.md))
- ✅ Revert to here: restores files and forks the conversation
- ✅ Codex agent (via the `codex` CLI)
- ✅ Per-tool permission prompts (Full access, Auto, Ask for commands, Ask for edits and commands)
- ✅ Clickable question cards when Claude asks the user something (`AskUserQuestion`), in every permission mode

### Right panel
- ✅ Changes: committed, uncommitted and untracked vs merge base with the target branch (the branch the workspace's PR merges into, or the one below it in a stack; else the branch it started from), with diff view. A Tree / Flat switch shows the files grouped into collapsible folders (single-folder chains folded, as on GitHub) or as one list of paths; the choice is remembered
- ✅ Code comments: click, drag or shift-click line numbers in the diff to comment; comments wait as chips in the composer (which stays below an open diff or file; diff and file tabs stay open when you go back to the chat) and go to the agent together, each with its file, lines and code
- ✅ All files tree with file preview, filter
- ✅ Find in a file or diff: ⌘F or the magnifier in the file's header, Enter and ⇧Enter step through matches, Esc closes
- ✅ Artifacts: files the agent wrote
- ✅ Checks: PR check runs, re-run failed jobs
- ✅ PR and check status stay fresh through ETag polling (free 304s), every 15s while focused; no webhook server needed
- ✅ A workspace adopts the existing PR of whatever branch is checked out in it, including one the agent switched to itself (orchestrator-started workspaces) and fork PRs
- ✅ Review: AI review in a new tab. Draft review comments (and the security review) write line comments with GitHub suggested changes straight into Your GitHub review, where you edit, delete or move them to the agent and submit them with your own comments as one Comment, Approve or Request changes review; comments off the PR's diff go in its summary; a rerun replaces the AI drafts you haven't edited. Claude Code /code-review lists findings, each with Add to review (choo-choo addition, [PRD](prd/review.md))
- ✅ Reviews in a project: open a PR's review in a project (PRs page menu, or Open in project on the Review tab) and Draft review comments and Security review follow that project's memory (the repo's outside a project); what you edit or delete in AI drafts is saved as review lessons in that memory when you submit; Settings › Reviews switches for both (choo-choo addition, [PRD](prd/review-memory.md))
- ✅ Create PR (agent commits, pushes, opens PR), draft option; PR status, open, squash merge, update a branch that is behind its base
- ✅ Expand context in the diff: an up arrow on each hunk header and a down arrow under the last hunk show the unchanged lines around a change, 20 at a time, as on GitHub ([PRD](prd/diff-context.md))
- ✅ Word-level highlights in the diff: within an edited line, the words that changed are shaded more strongly, as on GitHub
- ✅ Syntax colors in diffs, kept on the green and red rows together with the word-level highlights (choo-choo addition, [PRD](prd/markdown-diff.md))
- ✅ Markdown preview diffs: Markdown files' diffs open as the rendered document with added, removed and changed blocks marked and the changed words shaded inside them, and you can comment on a rendered block to the agent or your GitHub review; Markdown file tabs read rendered too, with a Preview | Code switch; ```mermaid blocks draw as diagrams (choo-choo addition, [PRD](prd/markdown-diff.md))
- ✅ Image diffs: a changed PNG or SVG shows before and after side by side (or the added or deleted image), click one to open it full size and flip between the two; SVGs keep a Code view (choo-choo addition, [PRD](prd/image-diff.md))
- ✅ Review findings inline in the diff, with Fix buttons; AI draft comments show there as review drafts, with their suggested change, Edit, Move and remove; Previous / Next on each draft goes through your GitHub review on the code, file by file, while the Review tab lists each AI draft as a one-line tl;dr that opens it in the diff; the Changes list shows comment counts per file
- ✅ Review findings in the chat as tiles (severity, file and line, what is wrong, the fix or suggested change) instead of the raw JSON block; a tile opens the diff at that line, and each has Ask the agent to fix this
- ✅ Add all PR comments to chat: unresolved review threads, change requests and comments, with file/line context; comment count on the PR chip; comments go to the composer as chips to send when ready, a list to read them in the app, and per-repo ignored commenters (bots)
- ✅ Line comments pick Agent or GitHub review (default by Build or Review mode); submit a GitHub review with Comment, Approve or Request changes; findings into your review; GitHub threads inline with Reply, Resolve, Ask agent; unsubmitted comments from a pending github.com review inline with Edit and Delete, and Submit review finishes that pending review with your drafts added; header says whose PR it is; the comment box formats Markdown and has Suggest change (the selected lines edited in place, with a live diff, posted as a ```suggestion block), drafts and GitHub threads (people's or bots') get Suggest change too, AI drafts have Discuss (the review agent answers and can rewrite the draft; what you said feeds review lessons), and comments and threads render as GitHub-flavored Markdown with suggestions drawn as diffs
- ✅ Coming back to an updated PR: Review mode takes the author's new commits into the worktree (fast-forward, never over local commits), drafts move to their new lines or are flagged when the code under them changed, outdated threads leave the diff for a collapsed group, and the Review tab shows what changed since your review and your open threads with Resolve and "Which are addressed?" (choo-choo addition, [PRD](prd/review-comments.md#when-the-pr-is-updated))
- ✅ Since your review: All changes | Since your review toggle on the Files list and diff shows only what the author changed since your last review, with merges from the base branch and clean rebases left out (choo-choo addition, [PRD](prd/review-updates.md))
- ✅ Build | Review switch per workspace (defaults from PR ownership, switch to collaborate); top right is one PR chip and one next-step button (Create PR, Fix checks, Address comments, Merge, or Submit review); extra tabs under More (choo-choo addition, [PRD](prd/workspace-modes.md))

### Bottom panel
- ✅ Terminal tabs (xterm + pty), persist across workspace switches (replayed scrollback never types into the shell)
- ✅ Setup script on workspace creation, Run ⌘R start/stop, archive script
- ✅ `choo-choo.json` / `conductor.json` scripts; `CONDUCTOR_*` and `CHOO_*` env vars

### Platform
- ✅ macOS menus and shortcuts, desktop notifications
- ✅ dmg/zip builds for Apple silicon and Intel, release workflow (signs and notarizes when secrets are set)
- ✅ Auto-update from GitHub releases (signed builds install in place; unsigned ones offer brew upgrade or the download page). An Auto-download toggle in Settings > Updates controls background downloads. The Update available and Update ready cards can be dismissed, and a footer Update button next to the version then downloads or restarts into the update ([PRD](prd/update-checks.md))
- ✅ Update channels: Stable (published releases) or Beta (a signed prerelease from every merge to main), in Settings > Updates. See [decision 0015](decisions/0015-beta-channel-uses-prereleases.md).
- ✅ Claude Code version and update check (Settings > Updates; runs `claude update` for an installed copy)
- ✅ What's new: the update card and Settings > Updates show the release notes of every version between yours and the update, in plain words (choo-choo addition, [PRD](prd/update-checks.md))
- ✅ Highlights after an update: the first launch after an update shows a What's new card with a GIF of each new feature, and Show me spotlights it; reopen it from the command palette or Settings > Updates, list every highlight so far with All highlights, or turn it off there (choo-choo addition, [PRD](prd/whats-new.md))
- ✅ Restart when idle: installing an update waits for running chats, and turns cut off by a restart, quit or crash pick up in the same session on the next launch (choo-choo addition, [decision 0021](decisions/0021-restart-waits-then-resumes.md))
- ✅ Linux (x64 AppImage and deb, unsigned): a deviation, since Conductor is Mac only. Packaging, release/beta/CI workflows, AppImage self-update, share links, PATH, fonts, a themed title bar, Ctrl shortcuts and MCP sign-in ([PRD](prd/linux.md), [decision 0025](decisions/0025-linux-appimage-deb-unsigned.md))
- 🚧 Windows (x64 NSIS installer, unsigned preview): a deviation, since Conductor is Mac only. The app, a Windows CI job that drives the packaged app end to end, and installers on releases and betas are in (PowerShell terminal, Git Bash scripts, `taskkill` Stop, themed title bar, Ctrl shortcuts, paths, MCP sign-in, missing-tools card, self-update); code signing, winget and Arm are still to do ([PRD](prd/windows.md), [decision 0026](decisions/0026-windows-nsis-unsigned.md))

### Beyond Conductor
- ✅ Shared sessions: share a workspace (branch, uncommitted files, chats) with coworkers through the repo's own remote; they continue with their own Claude login
- ✅ Orchestrator: one chat per repo that starts workspaces, briefs their agents, waits on them, follows up and keeps a memory file. It wakes itself with an automatic update when a workspace it started finishes, can run workspaces in a Claude Code cloud session, and watches each workspace's PR and CI checks. See [PRD](prd/orchestrator.md).
- ✅ Project groups: several repos share one orchestrator and one memory; it starts each workspace in the repo the work belongs to.
- ✅ Projects (on by default, switch in Settings › Projects, choo-choo addition): a project's orchestrator chat forwards each message to the right thread or starts one; threads are listed in a panel like Claude desktop projects; each thread owns the workspaces and PRs it starts, and the sidebar shows project › thread › repo › PR, all foldable, with a Pull requests row at the top of each project listing the PRs no thread started (colleagues' PRs opened to review). The orchestrator adds repos the work turns out to need (asking before it clones one), each project can pick an icon and color, a thread's work can be sorted by newest, oldest, PR number or title, projects can be dragged into any order, and project rows archive and restore like any workspace. Right-click a project or thread › Add pull request… to bring in any PR (paste a link, or pick one of yours or one waiting on your review), and right-click a PR row › Move to another thread, No thread, another project or out of projects. Threads resolve like archiving: hidden from the sidebar and Threads panel, kept under Resolved and in ⌘K, reopened by Reopen or a new message; a thread resolves on its own once all its work is merged, closed or archived (Settings switch). Forwarded messages carry the person's own words and images, copied by the app, with the orchestrator chat's note kept apart, and a thread can't save memory over a change another thread made meanwhile. Threads can be renamed (double-click) or renamed by Haiku from their conversation, and the Threads panel can be dragged wider or expanded over the pane. See [PRD](prd/projects.md).
- ✅ Automations (on with projects, choo-choo addition): checks that run on a schedule, a GitHub event (review requested, a PR I review changed for me, CI failed, PR reviewed, new issue or PR, optionally by label) or Run now, and open one workspace per finding in a project thread or a repo, capped per run and never twice for the same finding. See [PRD](prd/automations.md).
- ✅ Continue work (choo-choo addition): a chat that stops on the plan's usage limit is paused and joins Up next, an ordered list of what starts when the window resets, a few at a time and only until the new window is partly used. Home shows it while you're out of usage; Settings › Continue work holds the rules; Automations can run "When my usage window resets". Drag a workspace, project thread or project onto Up next (or right-click › Queue for next window…) to line it up. See [PRD](prd/continue-work.md).
- ✅ Usage page (choo-choo addition): plan window history (5-hour and weekly over 24h to a year, limit hits marked), where usage went by project, repo and folder, by model, busiest hours, and a limit-hit table. Click a hit to see what filled that window, estimated by workspace and chat. Readings are saved while Choo Choo runs; response summaries are copied from Claude Code's transcripts before its 30-day cleanup. Settings › Usage history. See [PRD](prd/usage-history.md).
- ✅ Save usage in project threads (choo-choo addition, on by default): workspaces hand threads a short report instead of their transcript, a thread gets one update per batch of finished workspaces, and project memory is sent only when it changes. Models in projects sets the model and thinking level for project chats (Sonnet, Low out of the box), threads and their workspaces, with per-project overrides. The Usage page's Project work card shows what threads, project chats and their workspaces used. Settings › General. See [PRD](prd/usage-savings.md).

## Build sequence
1. **Foundation**: app scaffold, layout, repos, worktree sessions, agent chat, Changes + diff, terminal.
2. **Workflow**: Create PR, Setup/Run scripts, @mentions, /commands, folders, archive, unread, auto-naming.
3. **Review & polish**: Checks, Review, Artifacts, All files, ⌘K, Settings, checkpoints, clone, notifications.
4. **Ship**: images, plan mode, packaging, release workflow.
5. **Parity gaps closed**: inline review comments, per-tool permission prompts, Intel build.

## Beyond Conductor

Features Conductor doesn't have. Each one is off until you turn it on in Settings › Extra agents. Agent prompts are adapted from [oh-my-pi](https://github.com/can1357/oh-my-pi) (MIT, see THIRD_PARTY_NOTICES.md).

- ✅ **Scout** (Haiku, read-only search): used for research in plan mode; `@scout` in the composer asks for it.
- ✅ **Reviewer** (Opus): the Review tab uses its stricter rules; "Review before opening a PR" has Create PR run it first and stop on P0/P1 findings; `@reviewer` asks for it.
- ✅ **Security reviewer**: adds a Security review button to the Review tab; its findings show in the same list and inline in diffs, tagged "security".
- ✅ **Quick worker** (Haiku): `/quick <task>` hands mechanical work to it.
- ✅ **Advisor**: after each finished turn, a second model reviews the turn with read-only tools and posts notes as a card with Send to agent and Dismiss. Per-chat Advisor toggle in the composer. A red dot in the sidebar marks a workspace with an unhandled blocker. Optional automatic sending of blockers, at most once per message.
- ✅ **Claude Code advisor**: Settings › Agents picks Claude Code's own advisor tool for Claude chats (my Claude Code setting, off, Fable, Opus or Sonnet). Claude consults it mid-task; each consultation shows as an "Advisor" line in the chat. Sits beside the post-turn advisor above.
- ✅ **Review plan** (always available, no setting): the plan card in plan mode has a Review plan button. Three fresh Opus reviewers (design, readiness, codebase fit) read only the plan and the repo, never the chat, and post findings as a card with Revise the plan and Dismiss. Adapted from Google's [Elephant-Goldfish Model](https://github.com/google/elephant-goldfish-model) (Apache 2.0).
- ✅ **Claude Code session controls** ([PRD](prd/claude-code-controls.md)): auto mode, a Goal button for `/goal`, fast mode, a spend cap per message, Compact, output styles (a default for every chat in Settings > Prompts, including a custom prompt, and a per-chat pick), Claude Code's own `/code-review` in the Review tab (labelled apart from Choo Choo's draft comments), and a list of running background tasks with Stop.
- ✅ **MCP servers** ([PRD](prd/mcp-servers.md)): Settings › MCP lists every server Claude Code loads for a repo, with status, tools and errors. You can add (HTTP, SSE or stdio; every repo or the repo's .mcp.json), remove, turn off per repo, retry, and sign in through Claude Code's /mcp.
- ✅ **Plugins and skills** ([PRD](prd/plugins.md)): Settings › Plugins lets you browse marketplaces (Anthropic's is one click away), install for every repo or one repo, turn plugins on or off, uninstall, and see what each one adds and costs. It also lists your own skills, commands and agents.
- ✅ **Add-ons** ([PRD](prd/add-ons.md), [author guide](addon-api.md)): Claude Code plugins that also add views to Choo Choo: in the sidebar, under a project, or as a tab beside a workspace. Settings › Add-ons adds sources (git repos, private ones included), installs, and turns add-ons on after showing their permissions in plain words. Views run in a sandbox and reach the app only through a permission-checked API (list, start, message and stop workspaces, the status of any pull request, opening a pull request in a workspace, own storage, notifications). An add-on can also keep working in the background, give the orchestrator tools, keep text files in a project's `.choo-choo` folder (and read the ones an agent left in its worktree), and put buttons in the app (at the top of a workspace, on sidebar rows, in the ⌘K palette), and a project's `choo-choo.json` can name the add-ons its team should have. An example lives in `examples/addons`. Develop add-on… loads an add-on or a marketplace from a folder and reloads it on save, with Reload and Inspect for each add-on (choo-choo addition).
- ✅ **PRs page** ([PRD](prd/pr-inbox.md)): a PRs item under Search lists open PRs waiting on your review and the ones you opened, across all repos, grouped by repo, like Arc's GitHub live folder. Each repo header folds with an arrow to hide its PRs for now (saved across restarts). Dropdown filters (Repo, Author, Review, Status, Updated) narrow the list until Reset, a remembered Sort dropdown orders it (recently or least recently updated, newest, oldest, largest or smallest change, title), and a cogwheel sets which orgs and repos this computer watches. Open → starts (or goes to) a workspace on the PR's branch with the Review tab open, cloning the repo first if needed.
- ✅ **Review updates** ([PRD](prd/review-updates.md), choo-choo addition): PRs you reviewed are marked on the PRs page, in the sidebar and with a macOS notification only when they change for you (the PR's own code, an answer to your comment, a new request, ready for review), never for a merge from main or a clean rebase. Settings › Reviews has a switch per reason, an editable ignore list and the check interval (1, 2, 5 minutes or your own). An opt-in switch there also sends a notification when a new PR asks for your review (not for the backlog already waiting); clicking it opens the PR on the Review tab.
- ✅ **Stacked PRs** ([PRD](prd/stacked-prs.md)): one workspace holds a stack of PRs for one feature, listed under it in the sidebar, with a switcher in the header and a Stack tab. Changes to a lower PR are rebased up the stack and pushed after each agent turn; conflicts go to the agent. Address feedback on one, some or all PRs, fixed bottom first with a restack after each. Link the stack on GitHub (GitHub's stacked pull requests), then "Merge through #N" merges a PR and every PR below it in one step, all or none, and takes them off the stack.
- ✅ **Comment mode** ([PRD](prd/comment-mode.md)): ⌘⇧K, click an element, type a note. In `npm run dev` it goes to the running checkout; in a release build Fix it opens a workspace on choo-choo itself (clone, or fork without push access) with the note and a screenshot, or opens a prefilled GitHub issue (never with a screenshot, since issues are public). The 💬 bubble at the bottom right turns it on in both, and Settings › General › Comment bubble hides it.
- ✅ Subagent calls show as one collapsible card per agent, with the steps it took inside.
- ✅ Settings › Claude Code: run the bundled binary or your installed `claude`. When Claude Code isn't signed in, the chat says to run `claude` and `/login`.
- ✅ Settings › Telemetry: OpenTelemetry export (metrics, log events, beta traces) from Claude agents to any OTLP collector, tagged with `choo.repo`, `choo.workspace` and `choo.branch`, plus `choo.project` and `choo.thread` for project work. Prompt and tool content are separate opt-ins.
- ✅ **Continue on phone**: hand a chat to Claude Code's Remote Control and steer it from the Claude app or claude.ai/code (QR code and link), then bring it back with the phone turns copied in. See [PRD](prd/remote-sessions.md).
- ✅ **Open in Claude desktop**: `/desktop` in the composer, a button on the chat tabs or the workspace ⋯ menu hands the chat to the Claude desktop app through Claude Code's own `claude --desktop --resume`, then Bring back copies the app's turns in. See [PRD](prd/remote-sessions.md).
- ✅ **Run in the cloud**: push a workspace to a Claude Code cloud session (`claude --cloud`) that keeps going with the Mac closed, send it follow-ups, and bring it back into the worktree with `claude --teleport`.
- ✅ Session usage graphs: per chat, tokens per Claude response (input, cache write, cache read, output) and context-window fill, by response or by time, with compactions marked and a table view. Read from Claude Code's own transcript, so no collector is needed and past sessions work too. Works in every workspace, including project orchestrators, threads and the workspaces threads start. Open from the right panel (More › Usage, or the Analytics panel beside an orchestrator or thread), the ⋯ menu, the Usage link after a turn, or ⌘K.
- ✅ Suggested next prompts: as in the Claude Code terminal, after a reply the empty message box shows Claude Code's guess at your next message in faint text, and Tab takes it. Uses the Agent SDK's `promptSuggestions`, so no extra model calls; Settings › General › Suggested next prompts turns it off. See [PRD](prd/prompt-suggestions.md).
- ✅ Context ring (choo-choo addition): a small ring in the composer shows how full this chat's context window is, with the percent beside it, neutral until 70%, then amber and red; a dot marks a compacted chat. Hover for tokens used and left, click for the usage graphs. Plan usage stays in the sidebar bars. See [PRD](prd/context-ring.md).
- ✅ Ask (choo-choo addition): a ❓ Ask button beside 💬 Comment answers "what is this?" and "how do I…?" from the docs bundled into the app. Ask outright, or point at any part of the app first; follow-ups keep the thread. Help › Ask how Choo Choo works… opens it too. See [PRD](prd/ask.md).
- ✅ Settings › Integrations: browser sign-in, tokens in the keychain. Notion signs in to Notion's hosted MCP with no setup; start a workspace from a Notion page or task, and agents get Notion's tools. With no sign-in in Choo Choo, a pasted Slack thread or Notion page link starts a workspace too: the agent reads it with the Slack or Notion MCP tools Claude Code already has (claude.ai connectors or your own Claude Code servers).
- ✅ **Claude Duet dispatcher** (choo-choo addition): Settings › Integrations › Claude Duet keeps a Remote Control session running with Choo Choo's tools, so Claude Duet or the Claude app can start workspaces and message projects and threads. Repos limited to all, picked repos or whole GitHub owners. See [PRD](prd/claude-duet.md).
- Everything runs on the official Agent SDK and an unmodified Claude Code binary, with each user's own sign-in through Claude Code's /login. Choo Choo never shows its own Claude login or handles tokens, which keeps it within Anthropic's terms. oh-my-pi's own Claude subscription login is not used: it impersonates Claude Code.
