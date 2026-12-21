/** Where an app update comes from and how it gets installed. */
export type AppUpdateMethod = 'auto' | 'brew' | 'download'

/** stable: published releases only. beta: also the prerelease built from every merge to main. */
export type UpdateChannel = 'stable' | 'beta'

export interface AppUpdateStatus {
  current: string
  channel: UpdateChannel
  latest?: string
  /** auto: a signed build updates itself. brew: `brew upgrade` swaps it. download: you install it from the release page. */
  method: AppUpdateMethod
  state: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'ready' | 'installing' | 'error' | 'unavailable'
  error?: string
  /** The release page. */
  url?: string
  checkedAt?: number
  /** Chats running right now, while an update is ready: restarting would cut their turns off. */
  running?: number
  /** "Restart to update" was clicked while chats ran: the app restarts once they finish. */
  restartWhenIdle?: boolean
}

export interface ClaudeUpdateStatus {
  /** Which Claude Code agents run: the copy bundled with the app or your installed `claude`. */
  source: 'bundled' | 'installed'
  /** Settings › General › Claude Code. With `newest`, source is whichever of the two is newer. */
  choice?: ClaudeBinaryChoice
  path?: string
  current?: string
  latest?: string
  /** Your installed `claude`, when one is found, so the UI can offer to switch to it. */
  installedPath?: string
  state: 'idle' | 'checking' | 'up-to-date' | 'available' | 'updating' | 'error'
  error?: string
  checkedAt?: number
}

/** newest: your installed `claude` when it's newer than the bundled copy, else the bundled one. */
export type ClaudeBinaryChoice = 'newest' | 'bundled' | 'installed'

/**
 * Which Claude Code agents run. `newest` picks your installed `claude` only when its version is known
 * and newer than the bundled copy, so a Claude Code with a new model works before Choo Choo ships it.
 */
export function pickClaude(choice: ClaudeBinaryChoice, installed: { path: string; version?: string } | undefined, bundledVersion: string | undefined): 'bundled' | 'installed' {
  if (!installed || choice === 'bundled') return 'bundled'
  if (choice === 'installed') return 'installed'
  return isNewer(installed.version, bundledVersion) ? 'installed' : 'bundled'
}

/**
 * `bundled` was the default before `newest` existed, so a saved `bundled` from then moves to `newest`
 * once. A `bundled` picked after that stays.
 */
export function upgradeClaudeBinary(s: { claudeBinary: ClaudeBinaryChoice; claudeBinaryUpgraded?: boolean }): { claudeBinary: ClaudeBinaryChoice; claudeBinaryUpgraded: true } {
  return { claudeBinary: !s.claudeBinaryUpgraded && s.claudeBinary === 'bundled' ? 'newest' : s.claudeBinary, claudeBinaryUpgraded: true }
}

/** Update can run `claude update` on your installed copy: it runs now, or `newest` switches to it once it's newer. */
export const canUpdateInstalledClaude = (c: Pick<ClaudeUpdateStatus, 'source' | 'choice' | 'installedPath'>) => c.source === 'installed' || (c.choice === 'newest' && !!c.installedPath)

export interface UpdateStatus {
  app: AppUpdateStatus
  claude: ClaudeUpdateStatus
}

/** The first x.y.z in some text, like `2.1.318 (Claude Code)` or `v0.2.0`. */
export function parseVersion(text: string | undefined | null): string | undefined {
  return text?.match(/\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/)?.[0]
}

/** Compares two versions: negative if a is older, positive if newer, 0 if equal. Pre-releases sort before their release, by semver rules. */
export function compareVersions(a: string, b: string): number {
  const split = (v: string) => {
    const full = parseVersion(v) ?? '0.0.0'
    const dash = full.indexOf('-')
    const core = dash < 0 ? full : full.slice(0, dash)
    return { nums: core.split('.').map(Number), pre: dash < 0 ? undefined : full.slice(dash + 1) }
  }
  const x = split(a)
  const y = split(b)
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] - y.nums[i]
  if (x.pre === y.pre) return 0
  if (x.pre === undefined) return 1
  if (y.pre === undefined) return -1
  // Dot-separated parts: numbers compare as numbers and sort before words; more parts wins a tie.
  const xs = x.pre.split('.')
  const ys = y.pre.split('.')
  for (let i = 0; i < Math.max(xs.length, ys.length); i++) {
    if (xs[i] === undefined) return -1
    if (ys[i] === undefined) return 1
    if (xs[i] === ys[i]) continue
    const xn = /^\d+$/.test(xs[i])
    const yn = /^\d+$/.test(ys[i])
    if (xn && yn) return Number(xs[i]) - Number(ys[i])
    if (xn !== yn) return xn ? -1 : 1
    return xs[i] < ys[i] ? -1 : 1
  }
  return 0
}

/** The newest version in a list, or undefined when it's empty. */
export function newestVersion(versions: (string | undefined)[]): string | undefined {
  return versions.filter((v): v is string => !!v).reduce<string | undefined>((best, v) => (!best || compareVersions(v, best) > 0 ? v : best), undefined)
}

export const isNewer = (latest: string | undefined, current: string | undefined) => !!latest && !!current && compareVersions(latest, current) > 0

/** The file electron-updater reads from a release on this platform. A release without it can't update the app in place. */
export function updateFile(platform: string): string {
  return platform === 'darwin' ? 'latest-mac.yml' : platform === 'linux' ? 'latest-linux.yml' : 'latest.yml'
}

/**
 * One short line for a failed update. electron-updater's errors carry the whole HTTP response and a stack
 * trace ("Cannot find latest-mac.yml in the latest release artifacts (…): HttpError: 404 … Headers: {…} at …").
 */
/** A failed in-app download is worth retrying in the app, unless the release has no update file for this build. */
export function canRetryDownload(text: string | undefined): boolean {
  return !/Cannot find \S+\.yml/.test(text ?? '')
}

export function shortUpdateError(text: string | undefined): string | undefined {
  if (!text) return text
  const missing = text.match(/Cannot find (\S+\.yml)/)
  if (missing) return `The release is missing ${missing[1]}, so it can’t download here.`
  const status = text.match(/HttpError: (\d{3})/)?.[1]
  let line = text.split('\n')[0].split(/\s(?:HttpError:|Headers:|at )/)[0].trim().replace(/[:\s]+$/, '')
  if (line.length > 160) line = `${line.slice(0, 157)}…`
  return status && !line.includes(status) ? `${line} (GitHub answered ${status})` : line
}
