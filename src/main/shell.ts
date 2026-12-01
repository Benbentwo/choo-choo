import { existsSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * Which shell runs what, per platform. macOS and Linux keep the login shell from $SHELL; Windows
 * uses PowerShell for the terminal tab and Git Bash for repo scripts, which are written for bash.
 */

type Env = Record<string, string | undefined>
type Exists = (p: string) => boolean

const isFile: Exists = (p) => {
  try {
    return existsSync(p) && statSync(p).isFile()
  } catch {
    return false
  }
}

/** Windows env var names are case-insensitive (`Path` vs `PATH`). */
function envPath(env: Env): string {
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH')
  return (key && env[key]) || ''
}

/**
 * Finds `name` on PATH. On Windows each of `exts` is tried in order (`.exe`, then `.cmd`, `.bat`),
 * because npm installs commands as `.cmd` shims. Returns the full path, or null.
 */
export function findOnPath(
  name: string,
  opts: { platform?: NodeJS.Platform; env?: Env; exts?: string[]; exists?: Exists } = {}
): string | null {
  const platform = opts.platform ?? process.platform
  const env = opts.env ?? process.env
  const exists = opts.exists ?? isFile
  const win = platform === 'win32'
  const p = win ? path.win32 : path.posix
  const exts = win ? (opts.exts ?? ['.exe', '.cmd', '.bat']) : ['']
  // A path, not a bare name: use it as given.
  if (/[\\/]/.test(name) || (win && /^[a-z]:/i.test(name))) return exists(name) ? name : null
  const dirs = envPath(env).split(win ? ';' : ':').filter(Boolean)
  const hasExt = win && /\.[a-z0-9]+$/i.test(name)
  for (const dir of dirs) {
    for (const ext of hasExt ? [''] : exts) {
      const full = p.join(dir.replace(/^"|"$/g, ''), name + ext)
      if (exists(full)) return full
    }
  }
  return null
}

/** True for `.cmd` and `.bat` files, which Windows can only start through cmd.exe (`shell: true`). */
export function needsShell(file: string, platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'win32' && /\.(cmd|bat)$/i.test(file)
}

/**
 * How to spawn a command that may be an npm shim. On Windows the full path is resolved (`.exe`,
 * `.cmd`, `.bat`) and `shell` is set only for `.cmd`/`.bat`. Elsewhere the name is returned as is.
 */
export function resolveCommand(
  name: string,
  opts: { platform?: NodeJS.Platform; env?: Env; exists?: Exists } = {}
): { file: string; shell: boolean } {
  const platform = opts.platform ?? process.platform
  if (platform !== 'win32') return { file: name, shell: false }
  const file = findOnPath(name, opts) ?? name
  return { file, shell: needsShell(file, platform) }
}

/** Quotes one argument for a POSIX shell. */
export function shellQuote(s: string): string {
  return /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`
}

/**
 * How a terminal runs a program from its argument list (claude handoffs). On Windows the program
 * starts directly, or for a `.cmd`/`.bat` shim through `cmd.exe /d /s /c` with a ready-made command
 * line (node-pty takes a string there as is). Elsewhere it goes through the login shell, as before.
 */
export function argvShell(
  argv: string[],
  opts: { platform?: NodeJS.Platform; env?: Env; exists?: Exists } = {}
): { file: string; args: string[] | string } {
  const platform = opts.platform ?? process.platform
  if (platform !== 'win32') return scriptShell(argv.map(shellQuote).join(' '), { platform, env: opts.env })
  const plan = spawnPlan(argv[0], argv.slice(1), { ...opts, platform })
  if (!plan.shell) return { file: plan.file, args: plan.args }
  return { file: 'cmd.exe', args: `/d /s /c "${[plan.file, ...plan.args].join(' ')}"` }
}

// cmd.exe metacharacters, escaped with ^ (the same rules cross-spawn uses).
const CMD_META = /([()\][%!^"`<>&|;, *?])/g

/** Escapes a command path for cmd.exe. */
export function escapeCmdCommand(file: string): string {
  return file.replace(CMD_META, '^$1')
}

/**
 * Quotes one argument for a program started through cmd.exe: first by the C runtime's rules,
 * then each cmd.exe metacharacter is ^-escaped. npm's `.cmd` shims pass `%*` on to node, which
 * cmd.exe reads a second time, so those need the escaping twice (`double`). Newlines can't be
 * passed through cmd.exe at all; send multi-line text another way (stdin).
 */
export function escapeCmdArg(arg: string, double = false): string {
  let a = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')
  a = `"${a}"`.replace(CMD_META, '^$1')
  return double ? a.replace(CMD_META, '^$1') : a
}

/**
 * How to spawn `name` with `args`. On Windows a `.cmd`/`.bat` shim runs through cmd.exe with every
 * argument escaped (`shell: true`); anything else, and every macOS/Linux spawn, runs as is.
 */
export function spawnPlan(
  name: string,
  args: string[],
  opts: { platform?: NodeJS.Platform; env?: Env; exists?: Exists } = {}
): { file: string; args: string[]; shell: boolean } {
  const { file, shell } = resolveCommand(name, opts)
  if (!shell) return { file, args, shell: false }
  const double = /\.cmd$/i.test(file)
  return { file: escapeCmdCommand(file), args: args.map((a) => escapeCmdArg(a, double)), shell: true }
}

const GIT_BASH_DEFAULTS = ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe']

/**
 * Git Bash on Windows: the standard Git for Windows install folders first, then `bash.exe` on PATH
 * (skipping WSL's `System32\bash.exe`, which isn't Git Bash). `onPath` says which one it was.
 */
export function findGitBash(
  opts: { env?: Env; exists?: Exists } = {}
): { path: string; onPath: boolean } | null {
  const env = opts.env ?? process.env
  const exists = opts.exists ?? isFile
  const fromEnv = env.CLAUDE_CODE_GIT_BASH_PATH
  if (fromEnv && exists(fromEnv)) return { path: fromEnv, onPath: false }
  const onPath = findOnPath('bash', { platform: 'win32', env, exts: ['.exe'], exists })
  const usable = onPath && !/\\system32\\/i.test(onPath) ? onPath : null
  if (usable) return { path: usable, onPath: true }
  for (const p of GIT_BASH_DEFAULTS) if (exists(p)) return { path: p, onPath: false }
  return null
}

let gitBashCache: { path: string; onPath: boolean } | null | undefined
function gitBash() {
  if (gitBashCache === undefined) gitBashCache = findGitBash()
  return gitBashCache
}

/**
 * Extra env for agents on Windows: Claude Code needs Git Bash, and finds it on its own only when
 * it is on PATH. Empty elsewhere.
 */
export function agentShellEnv(platform: NodeJS.Platform = process.platform): Record<string, string> {
  if (platform !== 'win32') return {}
  const bash = gitBash()
  return bash && !bash.onPath ? { CLAUDE_CODE_GIT_BASH_PATH: bash.path } : {}
}

/** The terminal tab's interactive shell: the login shell on macOS/Linux, PowerShell on Windows. */
export function interactiveShell(
  opts: { platform?: NodeJS.Platform; env?: Env; exists?: Exists } = {}
): { file: string; args: string[] } {
  const platform = opts.platform ?? process.platform
  const env = opts.env ?? process.env
  if (platform !== 'win32') return { file: env.SHELL || '/bin/zsh', args: ['-l'] }
  const pwsh = findOnPath('pwsh', { ...opts, platform, exts: ['.exe'] })
  return { file: pwsh ?? 'powershell.exe', args: ['-NoLogo'] }
}

/**
 * How to run a repo script (setup, run, archive): `$SHELL -lc` on macOS/Linux, Git Bash `-lc` on
 * Windows. Falls back to `bash.exe` on PATH when Git Bash wasn't found, which then fails visibly.
 */
export function scriptShell(
  command: string,
  opts: { platform?: NodeJS.Platform; env?: Env; bash?: string | null } = {}
): { file: string; args: string[] } {
  const platform = opts.platform ?? process.platform
  const env = opts.env ?? process.env
  if (platform !== 'win32') return { file: env.SHELL || '/bin/zsh', args: ['-lc', command] }
  const bash = opts.bash !== undefined ? opts.bash : (gitBash()?.path ?? null)
  return { file: bash ?? 'bash.exe', args: ['-lc', command] }
}

/**
 * Extra env for a repo script on Windows. Git Bash's login shell changes to the home folder unless
 * CHERE_INVOKING is set, and scripts must start in the workspace. Empty elsewhere.
 */
export function scriptEnv(platform: NodeJS.Platform = process.platform): Record<string, string> {
  return platform === 'win32' ? { CHERE_INVOKING: '1' } : {}
}

/** What's missing on Windows for agents and scripts to work: Git (with Git Bash) and the GitHub CLI. */
export function missingWindowsTools(): string[] {
  if (process.platform !== 'win32') return []
  const missing: string[] = []
  if (!findOnPath('git') || !gitBash()) missing.push('git')
  if (!findOnPath('gh')) missing.push('gh')
  return missing
}
