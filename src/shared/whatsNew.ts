import { compareVersions, newestVersion, parseVersion } from './updates'

/** What "Show me" does before it spotlights the target. */
export type WhatsNewAction = { kind: 'settings'; tab: 'updates' | 'plugins' | 'general' | 'appearance' | 'reviews' | 'projects' | 'integrations' }

/**
 * One highlight on the card shown after an update (docs/prd/whats-new.md). Bundled with the app: no
 * remote fetch, so a build can only show highlights for itself and older versions.
 */
export interface WhatsNewEntry {
  /** The release that ships it, x.y.z with no prerelease. Betas of that version show it too. */
  version: string
  /** Stable and unique forever: seen highlights are remembered by id. */
  id: string
  title: string
  /** One or two sentences. */
  body: string
  /** File name under src/renderer/src/assets/whats-new/. */
  gif: string
  /** A `data-tour` value; "Show me" spotlights `[data-tour="<target>"]`. */
  target?: string
  action?: WhatsNewAction
}

/** In any order; the card sorts by version, oldest first. */
export const WHATS_NEW: WhatsNewEntry[] = [
  {
    version: '0.4.1',
    id: 'auto-download',
    title: 'Updates on your schedule',
    body: 'Choose in Settings › Updates whether new versions download in the background. The update card can be dismissed; the Update button next to the version gets the update, or restarts into it, when you’re ready.',
    gif: 'auto-download.gif',
    target: 'auto-download',
    action: { kind: 'settings', tab: 'updates' }
  },
  {
    version: '0.4.1',
    id: 'chat-outline',
    title: 'An outline of every chat',
    body: 'A slim rail on the chat’s right edge has a tick for each message you sent. Hover it to see them by first line, and click one to jump back there.',
    gif: 'chat-outline.gif'
  },
  {
    version: '0.4.1',
    id: 'slack-links',
    title: 'Start from a Slack thread',
    body: 'Paste a Slack message link (or a Notion page link) as a new workspace’s source. The agent reads it with the Slack or Notion tools you already use in Claude Code, so there’s nothing to set up here.',
    gif: 'slack-links.gif'
  },
  {
    version: '0.4.1',
    id: 'ask-button',
    title: 'Ask how Choo Choo works',
    body: 'The ❓ Ask button at the bottom right answers from the app’s own docs. Ask “how do I…?”, or click Point at something and pick any part of the window to hear what it is and what it does.',
    gif: 'ask-button.gif',
    target: 'ask-button'
  },
  {
    version: '0.4.1',
    id: 'prompt-suggestions',
    title: 'Your next prompt, one Tab away',
    body: 'After each reply, the message box guesses what you’ll ask next and shows it greyed out. Press Tab to use it. Turn it off in Settings › General.',
    gif: 'prompt-suggestions.gif'
  },
  {
    version: '0.4.1',
    id: 'suggest-change',
    title: 'Suggest a change in a review comment',
    body: 'Click a line number in a PR’s diff to comment. Suggest change opens the line for editing and previews it as a diff; in your GitHub review it shows as a suggestion the author can apply.',
    gif: 'suggest-change.gif'
  },
  {
    version: '0.4.1',
    id: 'review-walkthrough',
    title: 'Go through AI review drafts on their code',
    body: 'AI drafts in your GitHub review read as one-line summaries. Click one to open it on its lines, or Go through in diff to step through them with Next, then submit.',
    gif: 'review-walkthrough.gif'
  },
  {
    version: '0.4.1',
    id: 'pr-comments',
    title: 'Address PR comments with your own note',
    body: 'Address N comments now adds the feedback to the message box as chips, so you can drop some and add a note before sending. Show comments in the PR menu lists them, and Ignore @author leaves a bot out for that repo.',
    gif: 'pr-comments.gif'
  },
  {
    version: '0.4.1',
    id: 'home-recent',
    title: 'Pick up where you left off',
    body: 'Home lists the threads and workspaces you were in lately, with their newest message and PR. Turn on Slack and Notion mentions to start a workspace from a message that needs you.',
    gif: 'home-recent.gif'
  },
  {
    version: '0.4.1',
    id: 'open-in-project',
    title: 'Open a mention in a project',
    body: 'Each Slack or Notion mention on Home has Open in project. Pick a project and a new thread starts there, reads the message with your Slack or Notion tools and suggests what to do, without replying or starting work until you say so.',
    gif: 'open-in-project.gif'
  },
  {
    version: '0.4.1',
    id: 'custom-theme',
    title: 'Build your own theme',
    body: 'Settings › Appearance › Build your own docks a palette beside your workspace. Start from any theme and pick each color; the app recolors as you go.',
    gif: 'custom-theme.gif'
  },
  {
    version: '0.4.1',
    id: 'add-pr',
    title: 'Bring a PR into a project',
    body: 'Right-click a project or thread and choose Add pull request… to paste a link or pick one of your PRs. Move to on a PR’s right-click menu sends it to another thread or project.',
    gif: 'add-pr.gif'
  },
  {
    version: '0.4.1',
    id: 'plan-comments',
    title: 'Comment on a plan',
    body: 'In Plan doc, hover a section and click + Comment, or Shift-click to take in several. Send them to Claude together, and it revises the plan to address each one.',
    gif: 'plan-comments.gif'
  },
  {
    version: '0.5.1',
    id: 'duet-auto-mode',
    title: 'Always allow Claude Duet’s messages',
    body: 'The Claude Duet dispatcher now starts in auto mode, so the Claude app’s “Always allow messages” switch works and you stop approving each message. It runs on Sonnet at low thinking; change either in Settings › Integrations.',
    gif: 'duet-auto-mode.gif',
    action: { kind: 'settings', tab: 'integrations' }
  },
  {
    version: '0.5.1',
    id: 'pr-notifications',
    title: 'Know when your PR is reviewed',
    body: 'Choo Choo now tells you when someone approves, requests changes on or comments on one of your PRs, and when a new PR asks for your team’s review, assigns you or mentions you. The bell on the PRs page picks which ones notify.',
    gif: 'pr-notifications.gif',
    action: { kind: 'settings', tab: 'reviews' }
  },
  {
    version: '0.5.1',
    id: 'model-providers',
    title: 'Gemini and Astra in your workspaces',
    body: 'The model menu now groups models by provider. Switch a workspace chat to Gemini or Gemini 4 Neon through the Gemini CLI, or to Codex or GPT-6.3 Astra through the Codex CLI, and keep going in the same chat. Each uses its own sign-in, or an API key in Settings.',
    gif: 'model-providers.gif'
  },
  {
    version: '0.5.1',
    id: 'run-in-terminal',
    title: 'Run Claude’s commands in your terminal',
    body: 'When Claude suggests a shell command, click Run on it. It runs in the workspace terminal, labelled as Claude’s, and its output goes back to the chat. What you type in the terminal yourself is never sent.',
    gif: 'run-in-terminal.gif'
  },
  {
    version: '0.5.1',
    id: 'pr-default-project',
    title: 'Open a repo’s PRs in a project',
    body: 'On the PRs page, pick a default project on a repo’s header. Every PR you open from that repo then lands in the project, so its AI review follows the project’s memory.',
    gif: 'pr-default-project.gif'
  },
  {
    version: '0.5.1',
    id: 'chat-width',
    title: 'Let chats use the whole pane',
    body: 'Set Chat width to Full in Settings › Appearance to stretch messages and the message box across the pane. Long lines in code blocks now wrap at either width instead of scrolling sideways.',
    gif: 'chat-width.gif',
    action: { kind: 'settings', tab: 'appearance' }
  },
  {
    version: '0.5.1',
    id: 'file-editing',
    title: 'Edit files in their tab',
    body: 'Click Edit on a diff or a file from All files to change it right there. Edits save on their own, and if Claude changes the same file, the editor takes its change or asks which version to keep.',
    gif: 'file-editing.gif'
  },
  {
    version: '0.5.1',
    id: 'pr-description',
    title: 'Read and edit a PR’s description',
    body: 'Choose View or edit description in the PR menu to read it formatted. Edit changes the title and description, and Save sends them to GitHub.',
    gif: 'pr-description.gif'
  },
  {
    version: '0.5.1',
    id: 'automation-rules',
    title: 'Automations as When, If, Then rules',
    body: 'Route PRs on their own: when a PR opens in a repo you name, if the author, size or your 5-hour window match, add it to a project and have an agent draft a review. Test this rule shows what it would do first.',
    gif: 'automation-rules.gif'
  },
  {
    version: '0.5.1',
    id: 'train-sounds',
    title: 'Train sounds when an agent needs you',
    body: 'Settings › General has a sound for when an agent finishes and one for when it needs you: a steam whistle, choo choo, a diesel horn, a crossing bell or a station chime. Play hears it first.',
    gif: 'train-sounds.gif',
    action: { kind: 'settings', tab: 'general' }
  },
  {
    version: '0.4.1',
    id: 'claude-duet',
    title: 'Hand work over from Claude Duet',
    body: 'Settings › Integrations › Claude Duet keeps a Remote Control session with Choo Choo’s tools. Ask Duet or the Claude app to start a workspace or message a project, and it lands here. Nothing listens to the internet.',
    gif: 'claude-duet.gif'
  },
  {
    version: '0.4.1',
    id: 'claude-artifacts',
    title: 'Claude artifacts, live in a tab',
    body: 'A claude.ai artifact link in chat opens the artifact live in a tab beside the chat, working like it does on claude.ai. Sign in to claude.ai once, on its own page, to see private and shared artifacts.',
    gif: 'artifacts.gif',
    target: 'artifact-settings',
    action: { kind: 'settings', tab: 'integrations' }
  }
]

/** What the main process keeps in state.json. */
export interface WhatsNewSeen {
  /** The newest app version that has opened. Never goes down. */
  lastSeenVersion?: string
  /** Highlight ids already shown and dismissed (or skipped on a fresh install or with the setting off). */
  seenHighlights?: string[]
}

/** 0.4.1-beta.98 → 0.4.1. An entry for 0.4.1 belongs to every beta of 0.4.1 as well as the release. */
const release = (v: string) => (parseVersion(v) ?? '0.0.0').split('-')[0]

const byVersion = (a: WhatsNewEntry, b: WhatsNewEntry) => compareVersions(a.version, b.version)

/** Entries this build knows about and is new enough for, oldest version first. */
export function availableHighlights(current: string, entries: WhatsNewEntry[] = WHATS_NEW): WhatsNewEntry[] {
  const top = release(current)
  return entries.filter((e) => compareVersions(e.version, top) <= 0).sort(byVersion)
}

export interface LaunchResult {
  /** Highlights to show now, oldest version first. Empty means no card. */
  pending: WhatsNewEntry[]
  /** Write this to state now (a fresh install, nothing pending, or highlights turned off). */
  save?: WhatsNewSeen
}

/**
 * Decides the card on launch.
 * - Fresh install (no state at all): remember this version and every highlight up to it, show nothing.
 * - Otherwise: every highlight up to this version's release that hasn't been seen, oldest first. Betas of
 *   x.y.z count as x.y.z, so a highlight added mid-cycle reaches the next beta, and the stable release
 *   doesn't show it again.
 * - Highlights off: mark them seen without showing, so turning it back on doesn't bring a backlog.
 * - A downgrade (or `npm run dev` at 0.1.0) shows nothing and never lowers lastSeenVersion.
 */
export function whatsNewOnLaunch(
  seen: WhatsNewSeen,
  current: string,
  opts: { fresh: boolean; enabled: boolean },
  entries: WhatsNewEntry[] = WHATS_NEW
): LaunchResult {
  const available = availableHighlights(current, entries)
  const ids = seen.seenHighlights ?? []
  const lastSeenVersion = newestVersion([seen.lastSeenVersion, current])
  if (opts.fresh && !seen.lastSeenVersion) return { pending: [], save: { lastSeenVersion, seenHighlights: union(ids, available) } }
  const pending = available.filter((e) => !ids.includes(e.id))
  if (pending.length && opts.enabled) return { pending }
  const next = { lastSeenVersion, seenHighlights: union(ids, pending) }
  const changed = next.lastSeenVersion !== seen.lastSeenVersion || next.seenHighlights.length !== ids.length
  return { pending: [], save: changed ? next : undefined }
}

/** After the card is dismissed or finished: those highlights are seen, and so is this version. */
export function markSeen(seen: WhatsNewSeen, current: string, shown: Pick<WhatsNewEntry, 'id'>[]): WhatsNewSeen {
  return { lastSeenVersion: newestVersion([seen.lastSeenVersion, current]), seenHighlights: union(seen.seenHighlights ?? [], shown) }
}

/** For reopening the card: the newest release up to this one that has highlights, and only those. */
export function latestHighlights(current: string, entries: WhatsNewEntry[] = WHATS_NEW): WhatsNewEntry[] {
  const available = availableHighlights(current, entries)
  const newest = available.at(-1)?.version
  return newest ? available.filter((e) => e.version === newest) : []
}

/** Every highlight this build has, grouped by release, newest release first (the history list). */
export function highlightHistory(current: string, entries: WhatsNewEntry[] = WHATS_NEW): { version: string; entries: WhatsNewEntry[] }[] {
  const groups: { version: string; entries: WhatsNewEntry[] }[] = []
  for (const e of availableHighlights(current, entries).reverse()) {
    const g = groups.find((x) => x.version === e.version)
    if (g) g.entries.unshift(e)
    else groups.push({ version: e.version, entries: [e] })
  }
  return groups
}

function union(ids: string[], more: Pick<WhatsNewEntry, 'id'>[]): string[] {
  const out = [...ids]
  for (const e of more) if (!out.includes(e.id)) out.push(e.id)
  return out
}
