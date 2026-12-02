import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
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

/** Which Claude Code agents run, following the Settings choice. Falls back to the bundled one if yours isn't found. */
export function claudeSource(): { source: 'bundled' | 'installed'; path?: string } {
  const mine = store.get().settings.claudeBinary === 'installed' ? installedExecutable() : undefined
  return mine ? { source: 'installed', path: mine } : { source: 'bundled', path: bundledExecutable() }
}

/** The Claude Code binary to run from a command line. Undefined lets the SDK find its own. */
export function claudeExecutable(): string | undefined {
  return claudeSource().path
}

/** The Claude Code binary for the Agent SDK (`pathToClaudeCodeExecutable`). See sdkPath. */
export function claudeSdkExecutable(): string | undefined {
  return sdkPath(claudeExecutable())
}
