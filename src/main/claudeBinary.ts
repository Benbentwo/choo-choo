import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { parseVersion, pickClaude } from '@shared/updates'
import { exec } from './exec'
import { spawnPlan } from './shell'
import * as store from './store'

let bundled: string | null | undefined

/**
 * The SDK ships the Claude Code binary in a per-platform package. In a packaged app that file sits in
 * app.asar.unpacked, which the SDK cannot find on its own, so we point it there.
 */
function bundledExecutable(): string | undefined {
  if (bundled !== undefined) return bundled ?? undefined
  bundled = null
  try {
    const pkg = require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/package.json`)
    // Windows paths use `\`, so match either separator after app.asar.
    const bin = join(dirname(pkg), process.platform === 'win32' ? 'claude.exe' : 'claude').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked')
    if (existsSync(bin)) bundled = bin
  } catch {
    /* let the SDK resolve it */
  }
  return bundled ?? undefined
}

/** The `claude` you installed yourself: first on PATH, then the usual install locations. */
export function installedExecutable(path = process.env.PATH ?? '', home = homedir()): string | undefined {
  const win = process.platform === 'win32'
  // On Windows an npm install of Claude Code is a claude.cmd shim; the native installer gives claude.exe.
  const names = win ? ['claude.exe', 'claude.cmd'] : ['claude']
  const dirs = [...path.split(delimiter).filter(Boolean), join(home, '.local', 'bin'), join(home, '.claude', 'local'), ...(win ? [] : ['/opt/homebrew/bin', '/usr/local/bin'])]
  for (const d of dirs) {
    for (const name of names) {
      const p = join(d, name)
      if (existsSync(p)) return p
    }
  }
  return undefined
}

/**
 * What an npm `claude.cmd` shim on Windows runs: the `bin` of the @anthropic-ai/claude-code package
 * installed next to it (a script, or the native binary). Undefined when it can't be read.
 */
export function shimTarget(cmd: string): string | undefined {
  const pkgDir = join(dirname(cmd), 'node_modules', '@anthropic-ai', 'claude-code')
  try {
    const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as { bin?: string | Record<string, string> }
    const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.claude
    const target = bin ? join(pkgDir, bin) : undefined
    return target && existsSync(target) ? target : undefined
  } catch {
    return undefined
  }
}

/**
 * The path to hand the Agent SDK. A `.cmd` shim only starts through cmd.exe, which can't carry an
 * agent's arguments (they hold newlines), so the SDK gets what the shim runs instead, or the bundled
 * binary when that can't be found. Everything else is passed through.
 */
export function sdkPath(path: string | undefined, fallback: () => string | undefined = bundledExecutable): string | undefined {
  if (!path || !/\.(cmd|bat)$/i.test(path)) return path
  return shimTarget(path) ?? fallback()
}

/** Runs your `claude`. On Windows an npm install is a .cmd shim, which only starts through cmd.exe. */
export function runClaude(path: string, args: string[], timeout: number) {
  const plan = spawnPlan(path, args)
  return exec(plan.file, plan.args, { timeout, shell: plan.shell })
}

/** The Claude Code version the SDK bundles, from its package.json (its exports map hides that file from require). */
export function bundledClaudeVersion(): string | undefined {
  try {
    const pkg = join(dirname(require.resolve('@anthropic-ai/claude-agent-sdk')), 'package.json')
    return parseVersion(String(JSON.parse(readFileSync(pkg, 'utf8')).claudeCodeVersion ?? ''))
  } catch {
    return undefined
  }
}

/** `claude --version` of a binary, or undefined when it can't be run. */
export async function binaryVersion(path: string | undefined): Promise<string | undefined> {
  if (!path) return undefined
  try {
    const { stdout } = await runClaude(path, ['--version'], 15_000)
    return parseVersion(stdout)
  } catch {
    return undefined
  }
}

// Your installed `claude` and its version, read at launch and on every update check (claudeSource is sync).
let installed: { path: string; version?: string } | undefined
let reading: Promise<void> | null = null

/** Reads your installed `claude`'s version again, e.g. after `claude update`. */
export function refreshInstalledClaude(): Promise<void> {
  return (reading ??= (async () => {
    const path = installedExecutable()
    installed = path ? { path, version: await binaryVersion(path) } : undefined
  })().finally(() => (reading = null)))
}

/** Resolves once your installed `claude`'s version has been read at least once (or reading failed). */
let firstRead: Promise<void> | null = null
export function installedClaudeRead(): Promise<void> {
  return (firstRead ??= refreshInstalledClaude().catch(() => undefined))
}

/**
 * Which Claude Code agents run, following the Settings choice (see pickClaude). Falls back to the
 * bundled one if yours isn't found, or, with `newest`, until its version has been read.
 */
export function claudeSource(): { source: 'bundled' | 'installed'; path?: string } {
  const choice = store.get().settings.claudeBinary
  // `installed` doesn't wait for the version read: it only needs the path.
  const mine = choice === 'installed' ? (installed?.path ?? installedExecutable()) : installed?.path
  const found = mine && existsSync(mine) ? { path: mine, version: installed?.path === mine ? installed.version : undefined } : undefined
  return pickClaude(choice, found, bundledClaudeVersion()) === 'installed' && found ? { source: 'installed', path: found.path } : { source: 'bundled', path: bundledExecutable() }
}

/** The Claude Code binary to run from a command line. Undefined lets the SDK find its own. */
export function claudeExecutable(): string | undefined {
  return claudeSource().path
}

/** The Claude Code binary for the Agent SDK (`pathToClaudeCodeExecutable`). See sdkPath. */
export function claudeSdkExecutable(): string | undefined {
  return sdkPath(claudeExecutable())
}
