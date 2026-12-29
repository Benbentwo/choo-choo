import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import type { ModelId, ModelProvider } from '@shared/models'
import type { ChatItem, Effort, Permission } from '@shared/types'
import { spawnPlan } from './shell'

export interface ProviderRun {
  model: ModelId
  cwd: string
  prompt: string
  effort: Effort
  /** Plan mode: read-only, no file edits. */
  readOnly?: boolean
  permission?: Permission
  /** Extra directories the agent may read and edit. */
  additionalDirectories?: string[]
  /** Gemini CLI only: policy files (`--policy`). */
  policyFiles?: string[]
  /** Antigravity CLI only: per-session settings (`--settings`), such as an orchestrator's permission rules. */
  agySettings?: Record<string, unknown>
  /** Existing provider session / thread id to resume. */
  sessionId?: string
  images: string[]
  env: Record<string, string>
  signal: AbortSignal
  onSession(id: string): void
  /** Called when the provider reports the concrete model it ran on (e.g. gemini-4-neon). */
  onModel?(model: string): void
  /** Gets the child process id so a stop that hangs can kill it. */
  onSpawn?(pid: number | undefined): void
  put(item: ChatItem): void
}

export interface ProviderResult {
  ok: boolean
  usage?: { input_tokens?: number; output_tokens?: number }
  model?: string
  durationMs?: number
}

const AUTH_ERROR = /not logged in|please run \/login|invalid api key|missing api key|api key not valid|api_key_invalid|authentication[_ ]error|unauthenticated|unauthorized|oauth token (?:has )?expired|\b401\b/i

/** A clearer message when a provider CLI isn't signed in. Every provider uses its own official login or optional API key. */
export function providerAuthHint(provider: ModelProvider, text: string | undefined): string | null {
  if (!text || !AUTH_ERROR.test(text)) return null
  switch (provider) {
    case 'claude':
      return "Claude Code isn't signed in. Open Terminal, run `claude`, and type /login to sign in with your Claude account. Or add an Anthropic API key in Settings."
    case 'google':
      return "Google's CLI isn't signed in. Open Terminal and run `agy login` (Antigravity CLI, personal Google accounts) or `gemini` (Gemini CLI), or add a Gemini API key in Settings."
    case 'openai':
      return "Codex CLI isn't signed in. Open Terminal and run `codex login` to sign in with your OpenAI account, or add an OpenAI API key in Settings."
  }
}

/**
 * Decodes data-URL images into a temp folder for CLI providers that accept image paths on disk.
 * Call `cleanup()` once the turn ends.
 */
export function writeTempImages(prefix: string, images: string[]): { dir: string; paths: string[]; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  const paths = images
    .map((url, i) => {
      const m = url.match(/^data:image\/(png|jpeg|gif|webp);base64,(.+)$/)
      if (!m) return null
      const p = join(dir, `image-${i}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`)
      writeFileSync(p, Buffer.from(m[2], 'base64'))
      return p
    })
    .filter((p): p is string => !!p)
  return {
    dir,
    paths,
    cleanup: () => rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Finds an installed CLI binary (`gemini`, `codex`, …) on PATH or in standard user install dirs,
 * and builds the cross-platform spawn plan (escaping `.cmd` shims on Windows).
 */
export function cliSpawnPlan(
  name: string,
  args: string[],
  opts: { platform?: NodeJS.Platform; env?: Record<string, string | undefined>; home?: string; exists?: (p: string) => boolean } = {}
): { file: string; args: string[]; shell: boolean } {
  const platform = opts.platform ?? process.platform
  if (platform === 'win32') return spawnPlan(name, args, { platform, env: opts.env, exists: opts.exists })
  const exists = opts.exists ?? existsSync
  const env = opts.env ?? process.env
  const home = opts.home ?? homedir()
  // POSIX paths even when the test runs on Windows, where path.join and path.delimiter differ.
  const dirs = [...(env.PATH ?? '').split(posix.delimiter).filter(Boolean), posix.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin']
  for (const d of dirs) {
    const full = posix.join(d, name)
    if (exists(full)) return { file: full, args, shell: false }
  }
  return { file: name, args, shell: false }
}
