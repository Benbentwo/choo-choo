# Choo Choo docs

Start here when you join the project, human or agent. These docs hold what the code alone doesn't tell you: what we're building, why, and the calls we've already made.

| Doc | What it covers |
|---|---|
| [Product overview](product.md) | Vision, who it's for, principles, scope and status |
| [Architecture](architecture.md) | Processes, modules, data on disk, how an agent turn runs |
| [Conductor parity plan](PARITY.md) | Feature checklist against Conductor |
| [PRDs](prd/) | One per feature area: problem, requirements, design, open questions |
| [Decision records](decisions/) | Choices we don't want to relitigate, with the reasons |
| [Writing an add-on](addon-api.md) | The add-on manifest, the sandbox and the host API |
| [Developing](development.md) | Building from source, rules of thumb for changing the code, comment mode |
| [README GIFs](demo-gifs.md) | Recording the feature GIFs from the real app with scripted agents |
| [Releasing](releasing.md) | Stable releases, betas, signing secrets and the Homebrew cask |
| [Claude issue to PR](claude-issues.md) | The `claude` label: Claude writes a draft PR from an issue, sandboxed and never auto-merged |
| [Brand](brand/) | Logo, palette and guidelines |

## PRDs

| Feature | Status |
|---|---|
| [Import from Conductor](prd/conductor-import.md) | Shipped |
| [Orchestrator](prd/orchestrator.md) | Shipped |
| [Projects](prd/projects.md) | Shipped, on by default |
| [Automations](prd/automations.md) | Shipped, on with projects; When/If/Then rules in review |
| [Shared sessions](prd/shared-sessions.md) | Shipped |
| [Archive and reflect](prd/archive-and-reflect.md) | Shipped |
| [Extra agents and advisor](prd/extra-agents.md) | Shipped |
| [Appearance](prd/appearance.md) | Shipped |
| [Comment mode](prd/comment-mode.md) | Shipped |
| [Ask how Choo Choo works](prd/ask.md) | In review |
| [Custom system prompts](prd/system-prompts.md) | Shipped (PR #32) |
| [Telemetry](prd/telemetry.md) | Shipped (PR #33, #37) |
| [Review plan](prd/plan-review.md) | Shipped |
| [Plan document](prd/plan-document.md) | Shipped |
| [Claude Duet dispatcher](prd/claude-duet.md) | In review (PR #221) |
| [Gemini project chats, local tool server, one writer per checkout](prd/gemini-orchestrator.md) | In review (experimental) |
| [Integrations](prd/integrations.md) | Notion shipped; Slack and Notion links without sign-in shipped (PR #193); Linear not merged |
| [Pick up where you left off, and Slack and Notion mentions on Home](prd/home-recent.md) | In review |
| [Add PR comments to chat](prd/pr-comments.md) | Shipped (PRs #48, #212) |
| [Line comments to the agent or a GitHub review](prd/review-comments.md) | Shipped (PR #84) |
| [AI-drafted review comments in your GitHub review](prd/review.md) | Shipped (PRs #184, #189) |
| [Reviews in a project: project memory and review lessons](prd/review-memory.md) | In review |
| [Markdown preview diffs and syntax-colored diffs](prd/markdown-diff.md) | Shipped (PR #137, Mermaid #145) |
| [Image diffs (PNG and SVG)](prd/image-diff.md) | Shipped (PR #141) |
| [Edit files in their tab](prd/file-editing.md) | In review |
| [Show more of the file around a diff](prd/diff-context.md) | Shipped (PR #185) |
| [Remote sessions (phone, cloud and Claude desktop)](prd/remote-sessions.md) | Shipped |
| [Update checks](prd/update-checks.md) | Shipped |
| [What's new after an update](prd/whats-new.md) | Shipped (PR #194) |
| [Claude Code session controls](prd/claude-code-controls.md) | Shipped (PR #49) |
| [Model providers (Gemini, Neon, Codex, Astra)](prd/model-providers.md) | In progress |
| [MCP servers](prd/mcp-servers.md) | Shipped (PR #50) |
| [Plugins and skills](prd/plugins.md) | Shipped (PR #51) |
| [Managing projects, and PR status](prd/projects-and-pr-status.md) | Shipped (PR #53) |
| [PRs page](prd/pr-inbox.md) | Shipped |
| [Review updates: notify on meaningful PR changes, Since your review](prd/review-updates.md) | Shipped |
| [Add-ons](prd/add-ons.md) | Shipped: views, background pages, orchestrator tools, project pins, buttons, dev mode |
| [Arranging and renaming workspaces](prd/sidebar-workspaces.md) | Shipped (PR #62, #68) |
| [Stacked PRs](prd/stacked-prs.md) | Shipped (PR #65, #72) |
| [Subscription limits in the sidebar](prd/subscription-limits.md) | Shipped (PR #75, #76) |
| [Context ring in the composer](prd/context-ring.md) | In review (PR #167) |
| [Suggested next prompts](prd/prompt-suggestions.md) | Shipped |
| [Chat outline and jump to latest](prd/chat-outline.md) | In progress |
| [Split panels](prd/split-panels.md) | Shipped (PR #73, #144) |
| [Build and Review workspace modes](prd/workspace-modes.md) | Shipped |
| [In-place workspaces (experimental)](prd/in-place-workspaces.md) | In progress, behind an Experimental switch |
| [Resizable sidebar and right panel](prd/resizable-panels.md) | Shipped (PR #112, #124) |
| [Continue work (resume at usage reset)](prd/continue-work.md) | Shipped (PR #103, #105) |
| [Usage history and the Usage page](prd/usage-history.md) | Shipped (PR #107) |
| [Save usage in project threads, and models by role](prd/usage-savings.md) | Shipped (PR #139) |
| [Rich copy from chat](prd/rich-copy.md) | Shipped |
| [Settings search](prd/settings-search.md) | Shipped (PR #118) |
| [Stop that always stops](prd/stop.md) | Shipped (PR #122) |
| [Run in terminal](prd/run-in-terminal.md) | In review |
| [GitHub link previews](prd/link-previews.md) | Shipped (PR #125, #126) |
| [Claude artifacts, live](prd/artifacts.md) | In review |
| [Live status and check-ins](prd/check-in.md) | Shipped (PR #128) |
| [Live Markdown in the message box](prd/live-markdown.md) | Shipped (PR #132) |
| [Attach files to a message](prd/file-attachments.md) | Shipped (PR #162) |
| [Linux builds](prd/linux.md) | Shipped (PR #156) |
| [Windows builds](prd/windows.md) | Unsigned preview (PR #171); signing, winget and Arm to do |
| [Train sounds for agent alerts](prd/train-sounds.md) | In review |

New feature? Copy [prd/TEMPLATE.md](prd/TEMPLATE.md) to `prd/<feature>.md` and add a row above.

## Decision records

| # | Decision |
|---|---|
| [0001](decisions/0001-official-claude-access-only.md) | Agents use the official Agent SDK and an unmodified Claude Code binary; no Choo Choo Claude login |
| [0002](decisions/0002-no-oh-my-pi-backend.md) | No oh-my-pi backend; port its agents as opt-in features instead |
| [0003](decisions/0003-oauth-for-integrations.md) | Integrations sign in with OAuth; pasted tokens maybe later |
| [0004](decisions/0004-no-server-git-for-sharing.md) | No Choo Choo server: sharing and sync go through the repo's own git remote |
| [0005](decisions/0005-stack.md) | Electron, React and JSON files on disk |
| [0006](decisions/0006-add-ons-are-claude-code-plugins.md) | Add-ons are Claude Code plugins plus a Choo Choo manifest, sandboxed behind a permission-checked host API |
| [0007](decisions/0007-add-on-tools-run-in-a-background-page.md) | Add-on tools and background work run in a sandboxed background page, not in an MCP server |
| [0009](decisions/0009-add-ons-declare-buttons-the-app-draws-them.md) | Add-ons change the app's own interface only by declaring buttons in named places; the app draws them |
| [0010](decisions/0010-one-worktree-per-stack.md) | A stack of PRs lives in one workspace and one worktree; the app restacks with plain git |
| [0012](decisions/0012-github-stacks-for-merging.md) | Stacks are linked to GitHub's stacked pull requests and merged through them, all or none |
| [0013](decisions/0013-project-threads.md) | Projects: the orchestrator chat routes each message to a thread; the sidebar shows work by repo and PR, not by thread |
| [0014](decisions/0014-automations-own-page-polled-events.md) | Automations get their own page and target a project or a repo; GitHub events are polled while the app is open, no webhooks |
| [0015](decisions/0015-beta-channel-uses-prereleases.md) | The beta update channel is GitHub prereleases built and signed on every merge to main; stable stays manually published releases |
| [0017](decisions/0017-threads-own-their-prs.md) | A project's threads own their workspaces and PRs; the sidebar shows project › thread › repo › PR (supersedes part of 0013) |
| [0018](decisions/0018-add-on-dev-mode-reads-folders-in-place.md) | Add-ons under development are read from their folder and reload as it changes |
| [0019](decisions/0019-resume-only-after-reset.md) | Stopped chats resume only after the server's reset time and once /usage shows the window open; a few at a time, never by retrying or switching accounts |
| [0020](decisions/0020-usage-history-local-estimates.md) | Usage history stays on the Mac (window readings plus text-free response summaries), and per-workspace shares of a window are labeled estimates |
| [0021](decisions/0021-restart-waits-then-resumes.md) | Restarting for an update waits for running chats, and turns cut off by a restart, quit or crash resume their own session on the next launch |
| [0022](decisions/0022-orchestrator-prompt-stays-stable.md) | Orchestrator system prompts stay stable; context that changes, like project memory, is sent with a turn only when the session lacks that version |
| [0023](decisions/0023-projects-on-by-default.md) | Projects are on by default; the switch lives in Settings › Projects and earlier opt-outs still count |
| [0024](decisions/0024-issue-prs-are-sandboxed-and-reviewed.md) | PRs from `claude`-labeled issues come from a sandboxed, read-only Claude job and are never auto-merged |
| [0025](decisions/0025-linux-appimage-deb-unsigned.md) | Linux ships AppImage + deb, unsigned |
| [0026](decisions/0026-windows-nsis-unsigned.md) | Windows ships an NSIS installer, unsigned until Azure Artifact Signing |
| [0028](decisions/0028-duet-through-remote-control.md) | Claude Duet reaches Choo Choo through a Remote Control session, never an open port |
| [0029](decisions/0029-artifacts-in-a-claude-ai-web-pane.md) | Claude artifacts show in claude.ai's own page, in a locked-down pane the app never reads |
| [0030](decisions/0030-retry-mac-runner-shortages.md) | Mac jobs that never get a runner re-run on their own, alternating Apple silicon and Intel |
| [0031](decisions/0031-automation-rules-act-in-the-app.md) | Automations are When/If/Then rules: conditions and routing run in the app for free, and only actions start agents |
| [0032](decisions/0032-add-ons-pick-their-own-icons.md) | Add-ons pick their own icons: any Lucide icon by name, or an image file from the add-on, shown with `<img>` |
| [0033](decisions/0033-new-claude-models-without-a-hand-merge.md) | New Claude models without a hand merge: Agent SDK bumps merge themselves once green, and agents run the newer of the bundled and installed Claude Code |
| [0036](decisions/0036-local-tool-server.md) | Choo Choo's tools reach other agents (Gemini CLI, other apps) over a private token-checked socket, plus opt-in HTTP on 127.0.0.1; local network later, with pairing |

New decision? Copy [decisions/TEMPLATE.md](decisions/TEMPLATE.md) to the next number.

## Keeping docs current

- A PR that adds or changes a feature updates its PRD (status, behavior, open questions) and `PARITY.md` if relevant.
- A PR that makes a call future work should respect adds a decision record.
- Docs describe how things are. Plans go under "Open questions" or "Future work" in the PRD, clearly marked.
