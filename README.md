<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/choo-choo-horizontal-dark.svg">
  <img src="docs/brand/choo-choo-horizontal-light.svg" alt="Choo Choo" width="420">
</picture>

**Run a team of Claude Code agents in parallel on your Mac.**<br>
Each agent gets its own git worktree. You review the diffs and ship the PRs from one window.

An open-source, MIT-licensed alternative to [Conductor](https://conductor.build).

[![CI](https://github.com/Benbentwo/choo-choo/actions/workflows/ci.yml/badge.svg)](https://github.com/Benbentwo/choo-choo/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/Benbentwo/choo-choo?label=download)](https://github.com/Benbentwo/choo-choo/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![macOS](https://img.shields.io/badge/macOS-Apple%20silicon%20%7C%20Intel-lightgrey)

[Download](https://github.com/Benbentwo/choo-choo/releases/latest) · [Features](#features) · [Coming from Conductor](#coming-from-conductor) · [Docs](docs/README.md) · [Contributing](#contributing)

</div>

<p align="center">
  <img src="docs/media/gifs/parallel-workspaces.gif" alt="Starting two workspaces from the sidebar. Each agent works in its own git worktree, and the two chats sit side by side in split panes." width="900">
</p>

## Why Choo Choo

On November 4, 2026, the Conductor team [announced that Conductor is joining Meta](https://www.conductor.build/changelog/0.93.0-conductor-is-joining-meta). Conductor Cloud is winding down, and the Mac app will keep getting new models and critical bug fixes until early 2027. Congratulations to the team: they built a workflow a lot of developers now rely on.

Choo Choo is an open-source, community-driven option for people who want to keep working that way for the long run. The code is MIT-licensed, so anyone can read it, fork it and keep it going. It is built to be a drop-in switch: it follows Conductor's layout and workflow closely, and it reads the same `conductor.json` scripts and `CONDUCTOR_*` environment variables, so your repos work without changes. See [docs/PARITY.md](docs/PARITY.md) for the full feature checklist.

> Choo Choo is an independent project. It is not affiliated with, endorsed by or sponsored by the makers of Conductor or by Anthropic. "Conductor" and "Claude" are trademarks of their owners and are used here only to describe compatibility.

## Features

**Work in parallel**
- **Agents in isolated worktrees.** Press + to start a workspace: a fresh git worktree and branch where a Claude Code agent works without touching your other checkouts.
- **Chat built for coding agents.** Opus, Sonnet and Haiku with effort levels, plan mode, @file mentions, /slash commands and skills, image and file attachments, and "revert to here" checkpoints.
- **Plans you can edit.** In plan mode, **Plan doc** opens the plan beside the chat and fills it in as Claude writes it. Edit it yourself, see your edits and each revision under **Changes**, and **Approve and build** tells Claude to read your edits first. Comment on any section, or Shift-click a few, and send the comments to Claude together to have it revise the plan.

<p align="center">
  <img src="docs/media/gifs/plan-document.gif" alt="Plan mode is turned on and Plan doc opens beside the chat. Claude writes the plan and the document fills in next to the plan card. A line is added in Edit and saved, Changes shows it in green, and Approve and build has Claude read the edited plan before it starts." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/plan-comments.gif" alt="In the plan document beside the chat, + Comment on the Tests list adds a note asking for a declined-payment test. The Steps heading and first step are Shift-picked and get a note asking for a feature flag. Send 2 comments to Claude goes to the chat, and Claude rewrites the plan with a flag step and a new test." width="900">
</p>

- **Stop that always stops.** Stop (or Esc) shows Stopping… right away and ends the turn within seconds. If Claude doesn't respond, Force stop ends it and everything it started, and queued messages go back to the message box.
- **Attach any file.** Drop, paste or pick any file into the message box. Pictures go to Claude as images; other files show as chips and go as paths the agent reads in place.
- **Markdown as you type.** The message box formats `code`, **bold**, lists, links and code blocks in place, Slack-style, and sends plain Markdown.
- **Check in without stopping.** A running chat says what it's doing and for how long, such as "Waiting on run 48213 · 14m", or "Compacting" while Claude Code summarizes a long conversation. Press Check in, type `/btw` and a question, or just ask "how's it going?" to get a quick answer while Claude keeps working.
- **Orchestrator.** Tell a repo's orchestrator what you want and it splits the work into workspaces, briefs each agent, reads their diffs and follows up.
- **Projects** (on by default). One project per big goal, across several repos. The project chat routes each message to a thread, and each thread owns its workspaces and PRs. Add an existing PR to a project or thread, yours or a colleague's, and move work between threads and projects. A thread whose work is all merged or closed resolves itself and leaves the sidebar, still a click or ⌘K away. Rename a thread, or let Haiku name it from the conversation. Drag projects to put them in any order.
- **Automation rules.** When something happens (a schedule, a new PR in a repo you name, a review request, red CI), if your conditions match (repo, author, labels, size, how much of your 5-hour window is left), then route it to a project, open a workspace on the PR and have its agent draft a review, or ask the project chat. Test this rule shows what it would do with the open PRs before you save it.
- **Split panels and resizable panes.** Put workspaces, project threads and chats side by side, drag either sidebar to size it, and expand the right panel with ⌘⇧E. With a chat beside your files, the next file you click opens on the file side; drag file tabs between panes, and right-click one to close the others, the ones to its right, or all of them. Split by accident? **Unsplit** puts it back the way it was.
- **Pick up where you left off.** Home lists the threads and workspaces you were in last, with their latest message, whether they need you and where their PR stands. Turn on Slack and Notion mentions to see what's waiting on you there too, each a click from a new workspace or a new thread in a project.

<p align="center">
  <img src="docs/media/gifs/automation-rules.gif" alt="A new automation: when a PR is opened in trailhead/web, if the author is not me, it changes at most 800 lines and at least 50% of the 5-hour window is left, then add it to the Trip checkout project and open a workspace that drafts a review. Test this rule marks two open PRs Would run and two No match, with the condition that stopped each." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/unsplit.gif" alt="A plan document is split to the right of a chat. Unsplit on its tab strip puts both tabs back in one group. The window is then split into two panes, and Unsplit above them goes back to the one with the workspace." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/thread-pane.gif" alt="A workspace's chat is split to the right. The empty pane's picker finds the project thread that started the workspace, and the thread opens beside its work. In the half-width pane the Threads list opens over the chat, and picking the orchestrator chat puts it away." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/projects-threads.gif" alt="A request in a project's chat starts a thread. The thread starts a workspace in each of two repos, and each agent makes its change in its own worktree." width="900"><br>
  <sub>Ask a project for something; it opens a thread, which starts a workspace (git worktree and agent) in each repo it touches.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/resolve-threads.gif" alt="A thread's two workspaces are archived, so the thread resolves on its own and shows a Resolved card. It leaves the sidebar for a Resolved list under the project, ⌘K still finds it, and Reopen brings it back." width="900"><br>
  <sub>Finished threads resolve themselves: out of the sidebar, never deleted, and back with Reopen.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/project-prs.gif" alt="A colleague's PR, Promo code in the cart, has been opened into the Trip checkout project to review, and the project's thread has started two workspaces with PRs of their own. The Pull requests row lists only the colleague's PR; the thread's two PRs stay under the thread. The row folds and unfolds, and clicking the PR opens its review." width="900"><br>
  <sub>PRs you opened into a project to review get their own list; PRs a thread started stay under that thread.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/add-pr.gif" alt="Right-clicking the Trip checkout project shows Add pull request. Its dialog lists your PRs and those waiting on your review; typing weather filters to Show trip weather on the itinerary, and clicking it opens the PR under the project's Pull requests row. Move to on the PR's right-click menu then sends it to the Faster itineraries project." width="900"><br>
  <sub>Add any PR to a project or thread by link or from your list, and move work between threads and projects.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/thread-names.gif" alt="The Threads panel is dragged wider. A thread is renamed by double-clicking its title, then renamed again from the sidebar's right-click menu with Regenerate name. Expand lists the threads across the whole pane, and picking one goes back to its chat." width="900"><br>
  <sub>Rename a thread, or let Haiku name it from the conversation. Drag the Threads panel wider, or expand it over the pane.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/reorder-projects.gif" alt="Four projects in the sidebar. Gift cards is dragged to the top and Trip checkout to the bottom, with a line showing where each will land." width="900"><br>
  <sub>Drag projects into the order you want; it sticks.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/file-tabs.gif" alt="A diff tab is right-clicked and split to the right of the chat. With the chat focused, the next file clicked in Changes still opens on the file side. A file tab is dragged into the chat's group, and Close all tabs from the right-click menu clears the file side." width="900"><br>
  <sub>Files open beside the chat, not over it. Drag file tabs between panes, and right-click one to close several at once.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/file-editing.gif" alt="CartSummary.tsx's diff is open from Changes. Edit opens the file in an editor tab; Total is changed to Trip total and the tab shows Saved on its own. Claude is then asked to shorten the button label, and the editor picks up its change to the same file. Done goes back, and the diff shows both edits." width="900"><br>
  <sub>Edit a file right where you read it. Edits save on their own, and when Claude changes the same file the editor keeps up instead of overwriting it.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/home-recent.gif" alt="Home lists Pick up where you left off: two workspaces with their PRs and a project thread whose two PRs show in its row, each with its latest message. Also show Slack and Notion mentions adds a row of a Slack thread and a Notion task that mention you; Start workspace on the Slack one opens a new workspace with that thread as its source, and Open in project on another starts a project thread that reads it and suggests what to do." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/composer-markdown.gif" alt="Typing in the message box: backtick-wrapped names turn into inline code as soon as the closing backtick is typed, double asterisks turn bold, a list and a code block format as they're typed. Clicking into inline code shows its backticks again. Sent, the message looks the same in the chat." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/file-attachments.gif" alt="Four files are picked with the attach button and show as chips above the message box. One is removed with its ×. The message is sent with the remaining three listed as paths, and Claude reads each one." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/chat-outline.gif" alt="A chat with five messages. Hovering the slim rail of ticks on the chat's right edge lists the messages by their first line; clicking the first one scrolls back to it, and clicking a tick jumps to another." width="900"><br>
  <sub>Long chats get an outline: one tick per message you sent, on the chat's edge.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/check-in.gif" alt="Claude waits on a CI run. The line under the chat reads Waiting on run 48213 with a running timer. Check in adds a card explaining what it's waiting on and what comes next; typing How's it going? gets another quick answer while the run keeps going." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/compacting.gif" alt="Claude runs the booking tests, then the line under the chat reads Compacting with a timer while Claude Code compacts the long conversation. When it finishes, Claude picks up where it was." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/stop.gif" alt="Claude is running a long test command and doesn't respond to Stop. The button shows Stopping…, then turns into Force stop; clicking it ends the turn and the chat shows Stopped by you." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/run-in-terminal.gif" alt="Asked why the dev server won't start, Claude suggests checking the Node and npm versions in a code block. Run on the block types it into the workspace terminal, labelled Claude, and the versions print there. The output goes back to the chat as a message, the block reads Exit 0, output sent to Claude, and Claude answers with its next step." width="900">
</p>

**Review and ship**
- **Build and Review modes.** Each workspace knows whether you're building it or reviewing someone else's PR, and the top right shows the PR and one button for the next step.
- **Review before you ship.** Diffs against the PR's target branch, with arrows that show more of the file around a change and a Tree or Flat file list. GitHub-style reviews: AI drafts line comments with suggested changes into your review, you edit, delete or add your own, then submit it with Comment, Approve or Request changes. Line comments can also go to the agent instead.
- **Reviews that remember.** Open a PR's review in a project and the AI drafts its comments following that project's memory: your conventions, decisions and lessons from past reviews. Give a repo a default project on the PRs page and its PRs always open there. What you reword or delete in its drafts becomes a short lesson for next time.
- **Markdown preview diffs.** A Markdown file's diff shows the rendered document with changed blocks marked, and you can comment right on it. Mermaid diagrams draw as diagrams. Code diffs keep their syntax colors on the green and red lines.
- **Image diffs.** A changed PNG or SVG shows before and after side by side. Click one to open it full size and flip between the two.
- **PRs page.** Every open PR waiting on your review, plus your own, grouped by repo. One click opens a workspace on the PR's branch. "Since your review" shows only what the author changed. The bell picks which new PRs, and which reviews of your own PRs, send a desktop notification.
- **Stacked PRs.** Keep a stack of PRs in one workspace, switch layers in one click, and let the app restack the PRs above after a change.
- **PRs in one click.** Create a PR or draft, watch checks, re-run failures and squash-merge, all through your `gh` login. Read a PR's description formatted, or edit its title and description, from the PR menu.
- **Address PR comments your way.** Address N comments adds the PR's feedback to the message box as chips, so you can drop some and add a note before sending. Show comments lists them in the app, and Ignore @author leaves a bot out of that repo's feedback.
- **GitHub link previews.** GitHub links in chat show as short pills like `web#488` with a state dot. Hover one for a small card with its title, state, checks, review and size, and open it in a workspace from there.

<p align="center">
  <img src="docs/media/gifs/ai-review.gif" alt="On a coworker's PR, the Review tab's Draft review comments runs an AI review. Three comments land in Your GitHub review as one-line summaries, two with suggested changes. One is reworded in place, the diff shows the drafts on their lines with their suggestions, and the review is submitted with Request changes; the comment on a line outside the diff goes in the summary." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/review-walkthrough.gif" alt="After Draft review comments, Your GitHub review lists three AI drafts as one-line summaries. Go through in diff opens the first draft on its line in the diff, marked Draft 1 of 3; Next steps to the second and third, the review list's highlight following along, and Ready to submit returns to the Review tab." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/suggest-change.gif" alt="On a coworker's PR, a line number in the diff is clicked and a comment is typed; its inline code formats as it's typed. Suggest change opens the line in its own box, previewed as a diff, and it's rewritten to use ===. Added to the GitHub review, the comment shows the old line in red and the suggested line in green, as GitHub does." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/pr-comments.gif" alt="On your own PR, Show comments in the PR menu lists four open comments: two from a reviewer on lines of CartSummary.tsx and two from a CI bot. Ignore @trail-ci[bot] leaves the bot out for this repo, and the button now reads Address 2 comments. Clicking it adds both comments to the message box as chips; a note is typed and sent, and the agent answers with what it changed for each comment." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/pr-description.gif" alt="On your own PR, View or edit description in the PR menu shows the PR's title and description formatted as Markdown. Edit turns it into a text box, a Testing section is typed at the end, and Save sends it to GitHub; the description now shows the new Testing heading." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/review-memory.gif" alt="A PR's Review tab says its AI review follows the repo's memory. Open in project picks Trip checkout, the workspace moves under that project in the sidebar, and the line now reads Trip checkout project, 1 lesson. Draft review comments drafts four comments that follow the project's conventions. One nit is deleted and one comment is shortened, the review is submitted, and two review lessons are saved to the project's memory." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/pr-default-project.gif" alt="On the PRs page, hovering the trailhead/web header shows Default project. Its menu lists the projects, and Search filters is picked. Opening Show trip weather on the itinerary then puts its workspace under Search filters in the sidebar, and its Review tab says the AI review follows the Search filters project's memory." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/diff-tools.gif" alt="The Changes list switches from Flat to Tree, grouping files into folders that fold and unfold. A Markdown file's code diff shows one changed line; the arrow above the hunk shows the lines above it, and the arrow below shows the rest of the file." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/markdown-diff.gif" alt="A Markdown file's diff opens as the rendered document: an edited sentence shows its old text in red above the new text in green, a removed list item is red and new sections are green. Clicking + Comment beside a list item opens the comment box, and the comment is queued for the agent under that item. Code shows the Markdown source, and a TSX file's diff keeps its syntax colors on the green and red lines." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/mermaid-diff.gif" alt="A Markdown file's diff with a Mermaid flowchart: the old diagram is drawn in red above the new one in green, which adds an Apple Pay branch. Clicking + Comment beside the new diagram queues a comment for the agent under it." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/image-diff.gif" alt="A changed PNG opens as Before and After side by side. Clicking After opens it full size, and the arrow keys flip between the two. A changed SVG shows the same preview, and its Code switch shows the line diff." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/prs-page.gif" alt="The PRs page lists PRs waiting on your review and your own, grouped by repo, with To review, Mine and All filters. A repo folds away, Author and Review dropdowns narrow the list, and Sort puts the largest changes first." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/pr-notifications.gif" alt="On the PRs page, the bell at the top right opens PR notifications: new PRs you're part of (direct requests, team requests, assigned to you, mentioned), when your own PR is reviewed (approved, changes requested, comments), and updates on PRs you reviewed. Team requests and Comments are switched off." width="900"><br>
  <sub>Pick which PRs and reviews send a desktop notification.</sub>
</p>

<p align="center">
  <img src="docs/media/gifs/link-previews.gif" alt="An agent's reply links two PRs, an issue and a file. Each GitHub link shows as a short pill with a state dot, and hovering one opens a small card: the PR's checks and review, the issue's labels, or the linked lines of the file." width="900">
</p>

**Stay on top of usage**
- **Plan limits in the sidebar**, and a **Usage page** with a year of plan window history, every limit hit, and which repos and chats used it.
- **Context ring.** A small ring in the message box shows how full this chat's context window is, turning amber at 70% and red at 90%. Hover it for tokens used and left; click it for the chat's usage graphs.
- **Up next.** Chats that stop at the usage limit resume in order when the window resets, along with any work you queue for the next window.
- **Lighter project threads.** Workspaces hand their thread a short report instead of a whole transcript, threads get one update per batch of finished work, and you pick the model and thinking level for project chats, threads and their workspaces, per project if you like. On by default; the Usage page shows what threads used next to the work they started.

<p align="center">
  <img src="docs/media/gifs/context-ring.gif" alt="A chat's first reply leaves its context window 32% full, shown by a ring beside the attach button. After a second message it reads 73% and turns amber, and hovering shows 146k of 200k used. Clicking the ring opens the chat's usage graphs." width="900">
</p>

**Make it yours**
- **Add-ons.** Claude Code plugins with a Choo Choo manifest add views, buttons and tools. Install them from any git repo, including private ones for your team. See [Writing an add-on](docs/addon-api.md).
- **Claude artifacts, live.** A claude.ai artifact link in chat opens the artifact in a tab beside the chat, working just as it does on claude.ai, and stays loaded while you switch tabs. Sign in to claude.ai once, on its own page, to see private and shared artifacts. Add-ons can open one too, such as a visual plan next to their page.
- **Integrations.** Start a workspace from a Slack thread or Notion page link; agents read it with the Slack and Notion connectors you already use in Claude Code, so there's nothing to set up. Sign in to Notion here to search pages too. MCP servers, plugins and skills are managed in Settings.
- **Appearance.** Themes, accents, fonts, size and density, or build your own theme with a palette that recolors the app as you pick. Set Chat width to Full to let messages use the whole pane; long code lines wrap at either width.
- **Output style.** Pick how Claude writes in every chat: Claude Code's built-in styles, ones from your plugins, or your own prompt. A chat can still pick its own from its model menu.
- **Suggested next prompts.** After a reply, the message box shows Claude Code's guess at what you'll ask next. Press Tab to use it.
- **Searchable Settings.** Press ⌘F in Settings and type; Enter jumps to the setting and highlights it.
- **Train sounds.** Pick a sound for when an agent finishes and one for when it needs you: a steam whistle, choo choo, a diesel horn, a crossing bell or a station chime, or the system sound.
- **Ask how it works.** Click ❓ Ask at the bottom right and ask how to do something, or point at any part of the app and ask what it does. Claude answers from the app's own docs with your Claude Code sign-in.

<p align="center">
  <img src="docs/media/gifs/output-style.gif" alt="In Settings, Prompts, Output style is set to Custom and a short prompt is typed: lead with the result, then at most three bullets. In a chat's model menu, the Output style section shows Settings default (Custom) checked, with Default, Proactive, Concise, Explanatory, Learning and Custom to pick from." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/prompt-suggestions.gif" alt="After a reply, the empty message box shows Add tests for the price breakdown in faint text with a Tab key hint. Pressing Tab fills the box and Enter sends it. When that reply finishes, the box suggests Commit this and open a PR." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/settings-search.gif" alt="Typing notif in Settings search lists matching settings from General, Reviews and Continue work. Enter opens one and highlights it, then dark mode finds Theme." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/train-sounds.gif" alt="Settings, General. Sound when done is set to Steam whistle and played with its Play button, then Sound when it needs you is set to Crossing bell and played." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/custom-theme.gif" alt="Settings › Appearance › Build your own closes Settings and docks a Custom theme palette beside a workspace. Start from Forest turns the app green, then typing new Background, Panels and Sidebar colors recolors it as each one is entered, and Done keeps the theme." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/chat-width.gif" alt="A reply with a table and a code block sits in a centered column, its long line wrapped. In Settings › Appearance, Chat width is switched from Standard to Full, and back in the chat the messages, the code block and the message box stretch across the whole pane." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/ask.gif" alt="Clicking the Ask bubble at the bottom right opens a box. Asked how to review a coworker's PR with AI comments, Claude answers from the app's docs with the steps. Then Point at something is clicked, the PRs link in the sidebar is clicked, and Claude says what the PRs page is and what can be done there." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/artifacts.gif" alt="An agent answers with a link to a claude.ai artifact, shown in chat as a pill. Clicking it opens the artifact, a milestone plan of nine tickets and what blocks what, in a tab beside the chat. Hovering a ticket lights up the tickets it blocks and the ones blocking it. Going back to the chat and to the artifact's tab again shows it still loaded." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/slack-link.gif" alt="In a new workspace, the source menu's Slack tab takes a pasted Slack message link. The workspace starts from it: the agent reads the thread with its own Slack tools, fixes the cart total bug the thread reports and runs the tests." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/claude-duet.gif" alt="Settings › Integrations › Claude Duet is turned on and shows Connected with the dispatcher's session link, Start in auto mode ticked, and the dispatcher model set to Sonnet at Low thinking. Moments later a request from Claude Duet starts a workspace, Save cart items for later, in trailhead-web; its first message is labelled From Claude Duet, and the agent, in plan mode, proposes a plan and waits." width="900">
</p>

**Everywhere else**
- **Hand work over from Claude Duet.** Turn on Settings › Integrations › Claude Duet and a Claude Code session named Choo Choo dispatcher stays connected through Remote Control. Ask Duet, claude.ai/code or the Claude app to start a workspace or send something to a project, and it lands here. Nothing on your computer listens to the internet, and the dispatcher can only use Choo Choo's tools. It starts in auto mode, so the Claude app's Always allow messages switch works, on a light model at low thinking; both are settings.
- **Continue on your phone, in the cloud or in Claude desktop**, and bring the chat back when you return.
- **Shared sessions.** Send a coworker a link to your workspace: branch, uncommitted changes and chats.
- **Copy that pastes well.** Replies copy cleanly into Notion and Docs, or as Slack-ready text, and file links point at GitHub.
- **Real terminals.** Setup, Run (⌘R) and terminal tabs per workspace, driven by `choo-choo.json` or `conductor.json`. Run on a command Claude suggests types it into the workspace terminal and sends the output back to Claude.
- **Gemini and Codex too.** A workspace chat can switch to Google's Gemini or Gemini 4 Neon through the Gemini CLI, or to OpenAI's Codex or GPT-6.3 Astra through the Codex CLI. The model menu groups them by provider, and each CLI uses its own sign-in or an API key in Settings.

<p align="center">
  <img src="docs/media/gifs/model-providers.gif" alt="A workspace chat answered by Claude. The model menu lists Claude, Google and OpenAI models in groups; picking Neon adds a Switched to model Neon line, and the next question is answered by Gemini 4 Neon in the same chat, with its file read shown as a tool call." width="900">
</p>

- **Keyboard first.** ⌘K search, ⌘T/⌘W tabs, ⌘B/⌘J panels, ⌘⇧U next unread.
- **Native Mac app.** Signed and notarized builds for Apple silicon and Intel that update themselves, on a Stable or Beta channel. **What's new** shows what an update brings, and restarting waits for running chats; a chat that a restart cuts off picks up where it left off. Updates download in the background unless you turn that off, and a ready update's card can be dismissed: **Update** in the sidebar footer restarts into it later.

<p align="center">
  <img src="docs/media/gifs/app-updates.gif" alt="An update has downloaded while a chat is running. What's new lists the changes since your version, and Restart when idle waits for the chat to finish before restarting." width="900"><br>
  <img src="docs/media/gifs/update-dismiss.gif" alt="The Update available card is dismissed. A small Update button appears in the sidebar footer beside the Settings gear. Clicking it downloads the update with the card still hidden, and clicking it again restarts into the new version." width="900">
</p>

<p align="center">
  <img src="docs/media/gifs/whats-new.gif" alt="After an update, a What's new card opens with six highlights, each a looping GIF with a title and a sentence. Next moves to the second. All highlights lists every highlight so far by release; picking Ask how Choo Choo works opens the card at it, and Show me spotlights the Ask button." width="900"><br>
  <sub>After an update, What's new shows each new feature in a short GIF, All highlights lists every one so far, and Show me points at it.</sub>
</p>

## Coming from Conductor

| | Conductor | Choo Choo |
|---|---|---|
| Source code | Closed | Open, MIT license |
| Agents | Claude Code, Codex | Claude Code (official Agent SDK), Codex, Gemini CLI |
| Workspaces | Git worktrees | Git worktrees at `~/choo-choo/workspaces/<repo>/<city>` |
| Repo scripts | `conductor.json` | `choo-choo.json`, falling back to `conductor.json` |
| Env vars | `CONDUCTOR_*` | `CONDUCTOR_*`, plus `CHOO_*` aliases |
| PRs and checks | Built in | Built in, via the `gh` CLI |
| Data | On your Mac | On your Mac, plain JSON files |

To switch, [install Choo Choo](#install), [sign in](#signing-in), then open Settings > Import from Conductor. It shows a preview, then brings over your projects, open workspaces (left where they are), their chats and your default model. Claude chats keep their session, so the agent picks up with full context. Conductor's database is copied and read, never changed. Your existing `conductor.json` setup and run scripts are picked up as they are.

Using Conductor Cloud? The import reads your Mac's local Conductor data, so first move each cloud workspace to your Mac in Conductor (right-click it > Transfer to local), then import.

## Install

With [Homebrew](https://brew.sh):

```sh
brew install --cask benbentwo/tap/choo-choo
```

Or download the `.dmg` from the [latest release](https://github.com/Benbentwo/choo-choo/releases/latest) (`arm64` for Apple silicon, `x64` for Intel) and drag Choo Choo to Applications.

On Linux (x64), download the `.AppImage` or the `.deb` from the same page. Linux builds are unsigned; the AppImage updates itself, and the `.deb` shows a link to the release page.

On Windows 11 (x64), download `ChooChoo-Setup-<version>-x64.exe` from the same page. It's a preview and unsigned: when Windows SmartScreen warns, click More info › Run anyway. Install [Git for Windows](https://git-scm.com/download/win) and the GitHub CLI first (`winget install Git.Git` and `winget install GitHub.cli`).

Mac builds are signed and notarized, and the app updates itself (Settings > Updates). To try new features early, pick Settings > Updates > Update channel > **Beta**: you'll get a signed build from every merge to `main`.

You'll also want the [`gh` CLI](https://cli.github.com/) (`brew install gh`, then `gh auth login`) for PR features.

## Signing in

Choo Choo runs agents through Anthropic's official [Claude Agent SDK](https://docs.claude.com/en/docs/agent-sdk/overview) and the unmodified Claude Code binary that ships with it. It never handles your Claude password or tokens itself. Use one of these:

1. **Your Claude Code login.** Install [Claude Code](https://docs.claude.com/en/docs/claude-code/setup), run `claude`, and sign in with `/login`. Choo Choo's agents use that login.
2. **An Anthropic API key.** Create one in the [Anthropic Console](https://console.anthropic.com/) and paste it into Settings > Anthropic API key, or set `ANTHROPIC_API_KEY`.

Your use of Claude is covered by Anthropic's terms for whichever sign-in you pick. Don't point Choo Choo at tools that reuse a Claude subscription by imitating Claude Code; that is against Anthropic's terms.

Codex and Gemini are optional: install the Codex CLI (`npm i -g @openai/codex`) and run `codex login`, or the Gemini CLI (`npm i -g @google/gemini-cli`) and run `gemini` to sign in. Each can use an API key from Settings instead.

## How it works

- Each workspace is a git worktree under `~/choo-choo/workspaces/<repo>/<city>`, on its own branch.
- App data lives in `~/Library/Application Support/Choo Choo/data`, as plain JSON files.
- Setup, run and archive scripts come from `choo-choo.json`, falling back to `conductor.json`.
- Scripts and agents see `CONDUCTOR_ROOT_PATH`, `CONDUCTOR_WORKSPACE_NAME`, `CONDUCTOR_WORKSPACE_PATH`, `CONDUCTOR_DEFAULT_BRANCH` and `CONDUCTOR_PORT`, also available as `CHOO_*`.
- The orchestrator keeps a memory file per repository at `~/choo-choo/memory/<repo>.md`, which you can edit.
- Integrations sign in through your browser (no pasted tokens), and their tokens are encrypted with the macOS keychain.
- Shared sessions are pushed to a hidden ref, `refs/choo-choo/shares/<id>`, in the repo's own remote. There is no Choo Choo server, so only people who can read the repo can open a share.
- Settings > Telemetry can send OpenTelemetry metrics, events and traces from agents to any OTLP collector. Only structure is exported unless you turn on content options.

Each feature has a PRD with the details in [docs/prd/](docs/README.md#prds).

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers how to send a change, and [docs/development.md](docs/development.md) covers building from source and the project docs.

## License

[MIT](LICENSE). Third-party notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
