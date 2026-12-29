/**
 * Search for the Settings window. Every setting a person might look for is listed here with
 * its section, its label as drawn, and the words someone might type instead. A test reads the
 * settings components and fails when a label there is missing from this list, so a new setting
 * shows up in search as soon as it ships.
 */

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'reviews'
  | 'projects'
  | 'continue'
  | 'usage'
  | 'agents'
  | 'prompts'
  | 'mcp'
  | 'plugins'
  | 'addons'
  | 'integrations'
  | 'updates'
  | 'telemetry'

export interface SettingEntry {
  section: SettingsSectionId
  /** The label as it appears in Settings. Also the text the window scrolls to. */
  label: string
  hint?: string
  /** Other words people use for it. Searched, never shown. */
  keywords?: string
  /** Shown under a result when the row only appears after something else is turned on. */
  needs?: string
}

const TELEMETRY_ON = 'Shown once Export telemetry is on.'
const ADVISOR_ON = 'Shown once Advisor is on.'
const DUET_ON = 'Shown once Claude Duet is on.'

export const SETTINGS_INDEX: SettingEntry[] = [
  // General
  { section: 'general', label: 'Default model', keywords: 'opus fable sonnet haiku gemini neon codex astra google openai claude provider llm' },
  { section: 'general', label: 'Default effort', keywords: 'thinking reasoning' },
  { section: 'general', label: 'Models in projects', hint: 'Model and thinking level for project chats, threads and the workspaces they start.', keywords: 'project chat thread workspace router sonnet opus effort thinking' },
  { section: 'general', label: 'Default permissions', hint: 'Full access, Auto, or ask before tools that change things.', keywords: 'approve allow bypass yolo auto mode prompt' },
  { section: 'general', label: 'Suggested next prompts', hint: 'Claude guesses your next message; Tab uses it.', keywords: 'prompt suggestion autocomplete ghost text next message predict tab' },
  { section: 'general', label: 'Messages sent while Claude works', hint: 'Steer sends now; Queue sends after Claude finishes.', keywords: 'steer queue interrupt follow up' },
  { section: 'general', label: 'Spend cap per message', hint: 'Stop a run once it costs this many dollars.', keywords: 'budget cost dollars limit money' },
  { section: 'general', label: 'Branch prefix', hint: 'New workspaces branch as prefix/name.', keywords: 'git branch name username' },
  { section: 'general', label: 'Claude Code', hint: 'Newest, bundled with the app, or your installed claude.', keywords: 'binary cli installed bundled executable newest newer version new models' },
  { section: 'general', label: 'Anthropic API key', keywords: 'token login sign in sk-ant claude' },
  { section: 'general', label: 'Gemini API key', hint: 'Optional API key for Gemini and Neon.', keywords: 'token login sign in google gemini neon aiza' },
  { section: 'general', label: 'OpenAI API key', hint: 'Optional API key for Codex and Astra.', keywords: 'token login sign in openai codex astra gpt sk' },
  { section: 'general', label: 'Notifications', hint: 'Notify when an agent finishes while the app is in the background.', keywords: 'alert notify done finished macos banner' },
  { section: 'general', label: 'Sound when done', hint: 'A train sound or the system sound when an agent finishes.', keywords: 'sound audio alert chime train whistle horn bell finished' },
  { section: 'general', label: 'Sound when it needs you', hint: 'A train sound or the system sound when an agent asks or wants permission.', keywords: 'sound audio alert chime train whistle horn bell attention question permission' },
  { section: 'general', label: 'Orchestrator updates', hint: 'Wake the orchestrator when a workspace it started finishes.', keywords: 'orchestrator wake report' },
  { section: 'general', label: 'Save usage in project threads', hint: 'Short handoff reports, one update per batch, memory sent only when it changes.', keywords: 'usage limit tokens cheaper savings threads orchestrator handoff' },
  { section: 'general', label: 'GitHub link previews', hint: 'Short pills and hover cards for GitHub links in chat.', keywords: 'hover card popover preview pill url pr pull request issue commit link unfurl' },
  { section: 'general', label: 'Auto save', hint: 'Edits in a file tab save a moment after you stop typing.', keywords: 'editor edit file save autosave write ide' },
  { section: 'general', label: 'Comment bubble', hint: 'The 💬 Comment and ❓ Ask buttons at the bottom right, for asking for app changes or how something works.', keywords: 'feedback comment mode pill floating button report bug suggest cmd shift k ask help question docs how' },
  { section: 'general', label: 'Pick up where you left off', hint: 'Home lists your recent threads and workspaces.', keywords: 'home recent continue resume last active threads workspaces' },
  { section: 'general', label: 'Slack and Notion mentions on Home', hint: 'Slack threads and Notion pages that mention you, with Start workspace.', keywords: 'home slack notion mentions inbox assigned connectors mcp' },
  { section: 'general', label: 'Workspaces folder', hint: 'Where new workspaces are created.', keywords: 'directory path worktree location disk' },
  { section: 'general', label: 'Import from Conductor', keywords: 'migrate conductor import move' },
  { section: 'general', label: 'Delete archived workspaces after', keywords: 'archive retention cleanup days' },
  { section: 'general', label: 'Also delete their branches', keywords: 'archive branch delete cleanup workspace names reuse' },

  // Appearance
  { section: 'appearance', label: 'Theme', keywords: 'dark light mode color scheme skin custom build your own create palette' },
  { section: 'appearance', label: 'Accent', hint: 'Used for highlights, unread dots, focus rings, links and the cursor.', keywords: 'color colour highlight' },
  { section: 'appearance', label: 'Interface size', hint: 'Scales text and controls together.', keywords: 'zoom text size font size bigger smaller scale' },
  { section: 'appearance', label: 'Density', hint: 'How much space sits around rows, buttons and panels.', keywords: 'compact comfortable spacing padding' },
  { section: 'appearance', label: 'Chat format', hint: 'Compact folds tool calls into one Working row.', keywords: 'compact verbose tool calls transcript' },
  { section: 'appearance', label: 'Chat width', hint: 'Keep messages in a centered column, or stretch them across the whole pane.', keywords: 'full wide narrow column margins messages transcript' },
  { section: 'appearance', label: 'Fonts', keywords: 'typeface font family' },
  { section: 'appearance', label: 'Interface', hint: 'The font for menus, chats and buttons.', keywords: 'font ui typeface' },
  { section: 'appearance', label: 'Code and terminal', hint: 'The monospace font.', keywords: 'font mono monospace typeface' },
  { section: 'appearance', label: 'Motion', keywords: 'animation' },
  { section: 'appearance', label: 'Reduce motion', hint: 'Turns off transitions and animations.', keywords: 'animation accessibility a11y' },

  // Reviews
  { section: 'reviews', label: "Tell me when a PR I'm reviewing changes for me", keywords: 'review updates notify pull request reviewer' },
  { section: 'reviews', label: "The PR's own changes moved", hint: 'New or edited code in the PR, not counting the base branch.', keywords: 'push commit' },
  { section: 'reviews', label: 'Someone answers my comment', keywords: 'reply thread' },
  { section: 'reviews', label: "I'm asked to review again", keywords: 're-request review request' },
  { section: 'reviews', label: 'A draft is marked ready for review', keywords: 'draft ready' },
  { section: 'reviews', label: 'Checks start failing', keywords: 'ci failing red build tests' },
  { section: 'reviews', label: 'Any push at all', hint: 'Even ones that change nothing in the PR.', keywords: 'push' },
  { section: 'reviews', label: 'Keep quiet about', keywords: 'ignore mute' },
  { section: 'reviews', label: 'Merges from the base branch', keywords: 'ignore merge main' },
  { section: 'reviews', label: 'Rebases that leave the changes the same', keywords: 'ignore rebase force push' },
  { section: 'reviews', label: 'Files matching these patterns', hint: 'Also left out of Since your review.', keywords: 'ignore glob lockfile generated' },
  { section: 'reviews', label: 'Changes under', hint: 'Skip changes smaller than this many lines.', keywords: 'ignore small lines threshold' },
  { section: 'reviews', label: 'Show it', hint: 'How review updates reach you.', keywords: 'notify display' },
  { section: 'reviews', label: 'Bold with a dot on the PRs page, and "new" on the sidebar', keywords: 'unread badge dot' },
  { section: 'reviews', label: 'macOS notification', hint: 'Clicking it opens the PR on Since your review.', keywords: 'notify alert banner' },
  { section: 'reviews', label: 'Only between', hint: 'Quiet hours for review notifications.', keywords: 'quiet hours do not disturb schedule time' },
  { section: 'reviews', label: 'Open reviewed PRs on "Since your review"', keywords: 'interdiff since last review' },
  { section: 'reviews', label: 'Sync "Viewed" ticks with GitHub', hint: "Each file in the diff gets GitHub's own Viewed tick.", keywords: 'viewed files checkbox' },
  { section: 'reviews', label: 'AI review comments', hint: 'Project memory and review lessons for AI reviews.', keywords: 'ai review memory project lessons' },
  { section: 'reviews', label: 'Use project memory in AI reviews', hint: 'Draft review comments and Security review read it before they comment.', keywords: 'memory conventions project ai review' },
  { section: 'reviews', label: 'Learn from my edits to AI drafts', hint: 'What you changed or deleted becomes review lessons in that memory.', keywords: 'lessons memory feedback learn ai drafts edits' },
  { section: 'reviews', label: 'Check GitHub every', keywords: 'poll interval refresh minutes' },
  { section: 'reviews', label: 'Notify me when someone asks for my review', hint: 'Desktop notifications when a PR newly asks for your or your team\'s review, assigns you, or mentions you.', keywords: 'review request notification alert reviewer asked team assigned mention desktop' },
  { section: 'reviews', label: 'Direct review requests', hint: 'Someone asks for your review directly.', keywords: 'direct review request notification desktop' },
  { section: 'reviews', label: 'Team review requests', hint: 'A PR is assigned to one of your GitHub teams.', keywords: 'team review request notification assigned codeowners desktop' },
  { section: 'reviews', label: 'PRs assigned to me', hint: 'A new PR adds you as an assignee.', keywords: 'assigned assignee new pr notification desktop' },
  { section: 'reviews', label: 'PRs that @mention me', hint: 'Someone @mentions you on a new PR.', keywords: 'mention @mention involved new pr notification desktop' },
  { section: 'reviews', label: 'Notify me when my PR is reviewed', hint: 'Desktop notifications when someone reviews one of your open PRs.', keywords: 'my pr reviewed approved changes requested comment notification own pull request desktop' },
  { section: 'reviews', label: 'Approved', hint: 'Someone approves your PR.', keywords: 'my pr approved review notification desktop' },
  { section: 'reviews', label: 'Changes requested', hint: 'Someone requests changes on your PR.', keywords: 'my pr changes requested review notification desktop' },
  { section: 'reviews', label: 'Review comments', hint: 'Someone leaves a comment-only review on your PR.', keywords: 'my pr review comments commented notification desktop' },

  // Projects
  { section: 'projects', label: 'Projects', hint: 'Your projects and their workspaces.', keywords: 'repos repositories remove delete workspaces manage' },
  { section: 'projects', label: 'Left on disk', hint: 'Workspace folders kept when these projects were removed.', keywords: 'orphan folders cleanup disk space' },

  // Continue work
  { section: 'continue', label: 'Resume paused chats when the limit resets', keywords: 'usage limit rate limit reset up next continue resume' },
  { section: 'continue', label: 'Start at most', hint: 'How many Up next items run at once.', keywords: 'concurrent parallel' },
  { section: 'continue', label: 'Stop starting new work once the window is at', keywords: 'percent usage window limit' },
  { section: 'continue', label: 'Order new paused chats by', keywords: 'priority sort queue' },
  { section: 'continue', label: 'Continue prompt', hint: 'Sent to a paused chat when it resumes.', keywords: 'resume message' },
  { section: 'continue', label: 'Also wait for weekly limits', keywords: 'weekly limit' },
  { section: 'continue', label: 'Keep Mac awake while work is waiting', keywords: 'sleep caffeinate power' },
  { section: 'continue', label: 'Notify me when Up next starts after a reset', keywords: 'notification alert' },

  // Usage history
  { section: 'usage', label: 'Keep usage history', keywords: 'usage tokens history dashboard privacy' },
  { section: 'usage', label: 'Keep for', hint: 'Older months are deleted when Choo Choo starts.', keywords: 'retention months usage history' },

  // Agents
  { section: 'agents', label: 'Scout', hint: 'Fast read-only explorer on Haiku.', keywords: 'agent subagent research' },
  { section: 'agents', label: 'Reviewer', hint: 'Bug-hunting reviewer on Opus.', keywords: 'agent subagent code review' },
  { section: 'agents', label: 'Security reviewer', hint: 'Adds a Security review button to the Review tab.', keywords: 'agent subagent security' },
  { section: 'agents', label: 'Quick worker', hint: 'Low-cost Haiku worker for mechanical edits.', keywords: 'agent subagent /quick' },
  { section: 'agents', label: 'Review before opening a PR', hint: 'Create PR has the reviewer check the changes first.', keywords: 'pull request review', needs: 'Shown once Reviewer is on.' },
  { section: 'agents', label: 'Advisor', hint: 'A second model reviews each finished turn.', keywords: 'second opinion check' },
  { section: 'agents', label: 'Advisor model', needs: ADVISOR_ON },
  { section: 'agents', label: 'Send blockers automatically', hint: 'Pass the advisor\'s blocker notes to the agent without waiting for you.', keywords: 'advisor blocker', needs: ADVISOR_ON },
  { section: 'agents', label: 'Claude Code advisor', keywords: 'advisor built in' },

  // Prompts
  { section: 'prompts', label: 'Output style', hint: 'How Claude writes its replies in chats.', keywords: 'tone format concise explanatory learning proactive custom style verbosity' },
  { section: 'prompts', label: 'Custom output style', hint: 'Your own prompt for how Claude writes.', keywords: 'tone format custom prompt style', needs: 'Shown once Output style is Custom.' },
  { section: 'prompts', label: 'All repos', hint: 'Instructions added to every chat.', keywords: 'system prompt custom instructions global' },
  { section: 'prompts', label: 'This repo', hint: 'Instructions added to chats in one repo.', keywords: 'system prompt custom instructions project' },

  // MCP, Plugins, Add-ons, Integrations
  { section: 'mcp', label: 'Servers Claude Code loads in', hint: 'Add, sign in to and remove MCP servers.', keywords: 'mcp server tools add model context protocol' },
  { section: 'plugins', label: 'Installed', hint: 'Claude Code plugins installed for every repo or one.', keywords: 'plugin uninstall' },
  { section: 'plugins', label: 'Browse', hint: 'Find plugins in your marketplaces.', keywords: 'plugin install marketplace' },
  { section: 'plugins', label: 'Your skills', hint: 'Skills, commands and agents in ~/.claude and the repo.', keywords: 'skill slash command' },
  { section: 'addons', label: 'Develop add-on…', hint: 'Load an add-on from a folder; it reloads as you save.', keywords: 'addon dev local folder' },
  { section: 'addons', label: 'Add source', hint: 'A git repo or folder that offers add-ons.', keywords: 'addon marketplace repo install' },
  { section: 'addons', label: 'From your sources', hint: 'Add-ons you can install.', keywords: 'addon install available' },
  { section: 'integrations', label: 'Linear', hint: 'Sign in to Linear.', keywords: 'issues tickets oauth integration' },
  { section: 'integrations', label: 'Notion', hint: 'Sign in to Notion.', keywords: 'docs pages oauth integration' },
  { section: 'integrations', label: 'Claude artifacts', hint: 'Sign in to claude.ai for artifact tabs, or sign out.', keywords: 'artifact claude.ai live embed sign in login visualizer page' },
  { section: 'integrations', label: 'Open artifact links in Choo Choo', hint: 'Artifact links in chat open as a tab beside the chat.', keywords: 'artifact claude.ai links browser tab embed' },
  { section: 'integrations', label: 'Claude Duet', hint: 'Let Claude Duet hand work to your projects, threads and workspaces.', keywords: 'duet remote control dispatcher delegate phone claude.ai assistant' },
  { section: 'integrations', label: 'Repos it may use', hint: 'All repos, or picked repos and GitHub orgs.', keywords: 'duet allowlist repositories limit org organization owner', needs: DUET_ON },
  { section: 'integrations', label: 'Start new workspaces in plan mode', hint: 'Duet workspaces propose a plan and wait.', keywords: 'duet plan approve', needs: DUET_ON },
  { section: 'integrations', label: 'Let other apps on this computer use these tools (experimental)', hint: 'Let MCP clients such as Antigravity start workspaces and update project memory.', keywords: 'antigravity cursor gemini cli mcp outside apps bridge socket token' },
  { section: 'integrations', label: "This computer's name", hint: 'Shown to apps that connect to Choo Choo.', keywords: 'machine label hostname name computer', needs: 'Shown once other apps are on.' },
  { section: 'integrations', label: 'Also answer over HTTP on this computer', hint: 'Streamable HTTP on 127.0.0.1 for apps that only connect to a URL.', keywords: 'http port localhost 127.0.0.1 url streamable mcp token', needs: 'Shown once other apps are on.' },
  { section: 'integrations', label: 'Ask me first', hint: 'Approve each workspace or message Claude Duet sends.', keywords: 'duet approve confirm permission prompt', needs: DUET_ON },
  { section: 'integrations', label: 'Start in auto mode', hint: 'Lets the Claude app always allow messages to the dispatcher.', keywords: 'duet auto mode permission always allow messages approve', needs: DUET_ON },
  { section: 'integrations', label: 'Dispatcher model', hint: 'The Claude Duet dispatcher’s model and thinking level.', keywords: 'duet dispatcher model thinking effort haiku sonnet cheap tokens', needs: DUET_ON },

  // Updates
  { section: 'updates', label: 'Check for Choo Choo updates', keywords: 'update version upgrade release' },
  { section: 'updates', label: 'Auto-download new updates', hint: 'Download updates in the background; you still pick when to restart.', keywords: 'update download automatic background' },
  { section: 'updates', label: 'Update channel', hint: 'Stable or Beta.', keywords: 'beta prerelease stable' },
  { section: 'updates', label: 'Show highlights after updates', hint: 'The What’s new card after an update, with a GIF of each new feature.', keywords: 'whats new highlights tour features gif changelog history all highlights' },
  { section: 'updates', label: 'Pick up interrupted chats after a restart', hint: 'Continue chats a restart, quit or crash cut off.', keywords: 'resume restart quit crash interrupted continue session' },
  { section: 'updates', label: 'Check for Claude Code updates', keywords: 'update version upgrade cli npm' },

  // Telemetry
  { section: 'telemetry', label: 'Export telemetry', keywords: 'opentelemetry otel otlp observability' },
  { section: 'telemetry', label: 'Endpoint', hint: 'OTLP base URL.', keywords: 'otlp url collector', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Protocol', keywords: 'grpc http otlp', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Headers', hint: 'Sent with every export, for auth.', keywords: 'auth api key otlp', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Service name', keywords: 'service.name otel', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Resource attributes', keywords: 'tags otel', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Metrics', keywords: 'counters otel', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Log events', keywords: 'logs otel', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Traces', keywords: 'spans tracing otel', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Include prompts', keywords: 'privacy otel', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Include tool inputs', keywords: 'privacy otel', needs: TELEMETRY_ON },
  { section: 'telemetry', label: 'Include tool output', keywords: 'privacy otel', needs: 'Shown once Include tool inputs is on.' },

  { section: 'projects', label: 'Project threads', hint: 'Orchestrator chats that route work to threads, plus Automations. On by default.', keywords: 'experimental orchestrator threads automations beta flag projects' },
  { section: 'projects', label: 'Project chat permissions', hint: 'Read-only or Auto commands for Gemini project chats on Antigravity CLI.', keywords: 'gemini antigravity agy auto mode shell scripts commands permissions read only orchestrator' },
  { section: 'projects', label: 'Gemini project chats and threads (experimental)', hint: 'Run project chats and threads on Gemini with the same Choo Choo tools.', keywords: 'gemini google orchestrator brain router thread model provider experimental antigravity' },
  { section: 'projects', label: 'In-place workspaces (experimental)', hint: "Let a project's workspaces work in its own checkout instead of a git worktree. Off by default.", keywords: 'in place worktree checkout no worktree main checkout experimental flag large repo lfs' },
  { section: 'projects', label: 'New workspaces', hint: 'Per project: a new worktree and branch, or in place in its checkout.', keywords: 'in place worktree workspace mode checkout', needs: 'Shown once In-place workspaces is on.' },
  { section: 'projects', label: 'Resolve finished threads', hint: 'Hide a project thread once all its work is merged or closed.', keywords: 'resolve resolved threads done hide archive auto merged closed' }
]

export interface SettingMatch {
  entry: SettingEntry
  score: number
}

const norm = (s: string) => s.toLowerCase().replace(/[“”"'’…]/g, '').replace(/\s+/g, ' ').trim()

/** How well one word matches an entry. Lower is better; -1 is no match. */
function wordScore(word: string, label: string, hint: string, keywords: string, sectionLabel: string): number {
  const starts = (s: string) => s.startsWith(word) || s.includes(' ' + word)
  if (starts(label)) return 0
  if (label.includes(word)) return 1
  if (starts(keywords)) return 2
  if (starts(hint)) return 3
  if (starts(sectionLabel)) return 4
  if (keywords.includes(word) || hint.includes(word)) return 5
  return -1
}

/**
 * Settings that match every word of the query, best first: label matches, then other words for
 * it, then its hint, then its section name. An empty query matches nothing.
 */
export function searchSettings(query: string, sectionLabels: Partial<Record<SettingsSectionId, string>> = {}, index: SettingEntry[] = SETTINGS_INDEX): SettingMatch[] {
  const words = norm(query).split(' ').filter(Boolean)
  if (!words.length) return []
  const out: SettingMatch[] = []
  index.forEach((entry, i) => {
    const label = norm(entry.label)
    const hint = norm(entry.hint ?? '')
    const keywords = norm(entry.keywords ?? '')
    const sectionLabel = norm(sectionLabels[entry.section] ?? entry.section)
    let score = 0
    for (const w of words) {
      const s = wordScore(w, label, hint, keywords, sectionLabel)
      if (s < 0) return
      score += s
    }
    if (label === norm(query)) score -= 1
    out.push({ entry, score: score * 1000 + i })
  })
  return out.sort((a, b) => a.score - b.score)
}

/** Sections with at least one match, and how many. */
export function matchCounts(matches: SettingMatch[]): Partial<Record<SettingsSectionId, number>> {
  const counts: Partial<Record<SettingsSectionId, number>> = {}
  for (const m of matches) counts[m.entry.section] = (counts[m.entry.section] ?? 0) + 1
  return counts
}

/**
 * Finds the row that draws a setting: the element holding the label text, widened to its row
 * (a <label> or a bordered row block). Returns null when the row isn't on screen, such as a
 * field shown only once another switch is on.
 */
export function findSettingRow(container: HTMLElement, label: string): HTMLElement | null {
  const want = norm(label)
  const walker = container.ownerDocument.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  let hit: HTMLElement | null = null
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (norm(n.textContent ?? '') === want && n.parentElement) {
      hit = n.parentElement
      break
    }
  }
  if (!hit) return null
  for (let el: HTMLElement | null = hit; el && el !== container; el = el.parentElement) {
    if (el.tagName === 'LABEL' || el.classList.contains('border-b')) return el
  }
  return hit
}
