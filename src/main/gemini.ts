import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import type { ChatItem, Effort, Permission } from '@shared/types'
import { killTree } from './processTree'
import { cliSpawnPlan, writeTempImages, type ProviderResult } from './cliProvider'

export interface GeminiRun {
  cwd: string
  prompt: string
  /** Optional `-m <model>` value (e.g. `gemini-4-neon` for Neon). Omitted for Gemini CLI's default model. */
  model?: string
  effort: Effort
  /** Plan mode: read-only approval mode, no edits. */
  readOnly?: boolean
  permission?: Permission
  /** Extra directories the agent may read and edit (`--include-directories`). */
  additionalDirectories?: string[]
  /** Policy files (`--policy`), such as the orchestrator's deny rules for write tools. */
  policyFiles?: string[]
  sessionId?: string
  images: string[]
  env: Record<string, string>
  signal: AbortSignal
  onSession(id: string): void
  onModel?(model: string): void
  /** Gets the Gemini process id, so a stop that hangs can kill it. */
  onSpawn?(pid: number | undefined): void
  put(item: ChatItem): void
}

/** How long Gemini CLI gets to stop after Ctrl-C before it is killed. */
export const GEMINI_KILL_MS = 5000

/** Maps Choo Choo's plan/permission settings to Gemini CLI's `--approval-mode`. */
export function geminiApprovalMode(o: { readOnly?: boolean; permission?: Permission }): 'plan' | 'auto_edit' | 'yolo' {
  if (o.readOnly) return 'plan'
  if (o.permission === 'edits') return 'auto_edit'
  return 'yolo'
}

/** Appends `@path` image references to the prompt so Gemini CLI loads attached images into context. */
export function geminiPromptWithImages(prompt: string, imagePaths: string[]): string {
  if (!imagePaths.length) return prompt
  const refs = imagePaths.map((p) => `@${p}`).join(' ')
  return prompt.trim() ? `${prompt}\n\n${refs}` : refs
}

/** Arguments for headless `gemini --output-format stream-json`, resuming a session when we have one. */
export function geminiArgs(o: {
  model?: string
  readOnly?: boolean
  permission?: Permission
  additionalDirectories?: string[]
  policyFiles?: string[]
  sessionId?: string
  /** Omitted when sending the prompt on stdin (Windows `.cmd` shims). */
  prompt?: string
}): string[] {
  const args = ['--output-format', 'stream-json', '--approval-mode', geminiApprovalMode(o)]
  if (o.model) args.push('-m', o.model)
  const dirs = (o.additionalDirectories ?? []).filter(Boolean)
  if (dirs.length) args.push('--include-directories', dirs.join(','))
  for (const f of o.policyFiles ?? []) args.push('--policy', f)
  if (o.sessionId) args.push('--resume', o.sessionId)
  if (o.prompt !== undefined) args.push('-p', o.prompt)
  return args
}

const TOOL_NAMES: Record<string, string> = {
  run_shell_command: 'Bash',
  shell: 'Bash',
  bash: 'Bash',
  read_file: 'Read',
  read_many_files: 'Read',
  write_file: 'Write',
  replace: 'Edit',
  edit_file: 'Edit',
  edit: 'Edit',
  list_directory: 'LS',
  glob: 'Glob',
  grep_search: 'Grep',
  search_file_content: 'Grep',
  google_web_search: 'WebSearch',
  web_search: 'WebSearch',
  web_fetch: 'WebFetch'
}

function normalizeToolName(raw: string): string {
  return TOOL_NAMES[raw] ?? TOOL_NAMES[raw.toLowerCase()] ?? raw
}

function normalizeToolInput(name: string, params: unknown): unknown {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return params
  const rec = params as Record<string, unknown>
  if ((name === 'Read' || name === 'Edit' || name === 'Write') && !rec.file_path && typeof rec.path === 'string') {
    return { ...rec, file_path: rec.path }
  }
  return rec
}

function stringifyOutput(output: unknown): string {
  if (typeof output === 'string') return output.slice(0, 20000)
  if (output == null) return ''
  return JSON.stringify(output).slice(0, 20000)
}

export interface GeminiParsed {
  items: ChatItem[]
  sessionId?: string
  model?: string
  result?: ProviderResult
}

/**
 * Stateful parser for `gemini --output-format stream-json` JSONL lines.
 * Pure and deterministic so stream handling can be unit-tested without spawning the CLI.
 */
export function createGeminiParser(nextId: () => string = randomUUID) {
  let streamItem: Extract<ChatItem, { kind: 'assistant' }> | null = null
  const tools = new Map<string, Extract<ChatItem, { kind: 'tool' }>>()
  let seenModel: string | undefined

  const flushStream = (): ChatItem[] => {
    if (!streamItem) return []
    const done: Extract<ChatItem, { kind: 'assistant' }> = { ...streamItem, streaming: false }
    streamItem = null
    return [done]
  }

  function feed(ev: any, now = Date.now()): GeminiParsed {
    if (!ev || typeof ev !== 'object') return { items: [] }
    switch (ev.type) {
      case 'init': {
        const sessionId = typeof ev.session_id === 'string' && ev.session_id ? ev.session_id : undefined
        const model = typeof ev.model === 'string' && ev.model ? ev.model : undefined
        if (model) seenModel = model
        return { items: [], sessionId, model }
      }
      case 'message': {
        if (ev.role !== 'assistant') return { items: [] }
        const content = typeof ev.content === 'string' ? ev.content : ''
        if (!content) return { items: [] }
        if (ev.delta) {
          if (!streamItem) streamItem = { id: nextId(), kind: 'assistant', text: '', streaming: true, ts: now }
          streamItem.text += content
          return { items: [{ ...streamItem }] }
        }
        const item: Extract<ChatItem, { kind: 'assistant' }> = streamItem
          ? { ...streamItem, text: content, streaming: false }
          : { id: nextId(), kind: 'assistant', text: content, streaming: false, ts: now }
        streamItem = null
        return { items: [item] }
      }
      case 'tool_use': {
        const items = flushStream()
        const id = typeof ev.tool_id === 'string' && ev.tool_id ? ev.tool_id : nextId()
        const name = normalizeToolName(String(ev.tool_name ?? ev.name ?? 'Tool'))
        const input = normalizeToolInput(name, ev.parameters ?? ev.input ?? {})
        const item: Extract<ChatItem, { kind: 'tool' }> = { id, kind: 'tool', name, input, ts: now }
        tools.set(id, item)
        items.push({ ...item })
        return { items }
      }
      case 'tool_result': {
        const id = typeof ev.tool_id === 'string' ? ev.tool_id : ''
        const t = tools.get(id)
        if (!t) return { items: [] }
        const err = ev.status === 'error' || ev.status === 'failed' || !!ev.error
        const rawOut = ev.output ?? ev.error?.message ?? ev.error ?? ''
        t.result = stringifyOutput(rawOut)
        t.isError = err
        return { items: [{ ...t }] }
      }
      case 'error': {
        const items = flushStream()
        const text = ev.message ?? ev.error?.message ?? 'Gemini error'
        items.push({ id: `err-${now}`, kind: 'error', text: String(text), ts: now })
        return { items }
      }
      case 'result': {
        const items = flushStream()
        const ok = ev.status !== 'error' && !ev.error
        if (!ok && ev.error) {
          const text = typeof ev.error === 'string' ? ev.error : (ev.error.message ?? 'Gemini turn failed')
          items.push({ id: `err-${now}`, kind: 'error', text: String(text), ts: now })
        }
        const stats = ev.stats as { input_tokens?: number; output_tokens?: number; duration_ms?: number; latency_ms?: number } | undefined
        const usage = stats && (stats.input_tokens != null || stats.output_tokens != null) ? { input_tokens: stats.input_tokens, output_tokens: stats.output_tokens } : undefined
        const durationMs = stats?.duration_ms ?? stats?.latency_ms
        return { items, result: { ok, usage, model: seenModel, durationMs } }
      }
      default:
        return { items: [] }
    }
  }

  /** Finalizes any open streaming text and returns unfinished tool calls (for abort/exit cleanup). */
  function finish(aborted = false): ChatItem[] {
    const out = flushStream()
    if (aborted) {
      for (const t of tools.values()) {
        if (t.result === undefined) {
          t.result = 'Stopped'
          t.isError = true
          out.push({ ...t })
        }
      }
    }
    return out
  }

  return { feed, finish }
}

/**
 * The environment for a headless Gemini CLI run. Gemini CLI refuses to run headless in a folder it
 * hasn't been told to trust, and every new workspace is a new folder, so each run trusts its own
 * worktree, as Claude Code and Codex already work there unattended.
 */
export function geminiEnv(base: Record<string, string | undefined>): Record<string, string | undefined> {
  return { ...base, GEMINI_CLI_TRUST_WORKSPACE: 'true' }
}

/** Runs one Gemini CLI turn (Gemini or Neon). Resolves with usage when the turn completes; rejects on failure or abort. */
export function runGemini(o: GeminiRun): Promise<ProviderResult> {
  const imgs = writeTempImages('choo-gemini-', o.images)
  const prompt = geminiPromptWithImages(o.prompt, imgs.paths)
  const extraDirs = [...(o.additionalDirectories ?? []), ...(imgs.paths.length ? [imgs.dir] : [])]

  return new Promise((resolve, reject) => {
    // On Windows gemini is an npm .cmd shim run through cmd.exe, which can't carry a multi-line
    // prompt: omit `-p` and pipe the prompt on stdin instead.
    const win = process.platform === 'win32'
    const args = geminiArgs({
      model: o.model,
      readOnly: o.readOnly,
      permission: o.permission,
      additionalDirectories: extraDirs,
      policyFiles: o.policyFiles,
      sessionId: o.sessionId,
      prompt: win ? undefined : prompt
    })
    const env = geminiEnv({ ...process.env, ...o.env })
    const plan = cliSpawnPlan('gemini', args, { env })
    const proc = spawn(plan.file, plan.args, {
      cwd: o.cwd,
      env,
      stdio: [win ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      shell: plan.shell,
      windowsHide: true
    })
    if (win) {
      proc.stdin?.on('error', () => {})
      proc.stdin?.end(prompt)
    }
    let stderr = ''
    let result: ProviderResult = { ok: false }
    const parser = createGeminiParser()
    o.onSpawn?.(proc.pid)
    let killTimer: ReturnType<typeof setTimeout> | undefined
    const onAbort = () => {
      if (plan.shell) return void killTree(proc.pid)
      proc.kill('SIGINT')
      killTimer = setTimeout(() => proc.kill('SIGKILL'), GEMINI_KILL_MS)
    }
    o.signal.addEventListener('abort', onAbort)
    proc.stderr!.on('data', (d) => (stderr = (stderr + d).slice(-4000)))
    createInterface({ input: proc.stdout! }).on('line', (line) => {
      let ev: any
      try {
        ev = JSON.parse(line)
      } catch {
        return
      }
      const parsed = parser.feed(ev)
      if (parsed.sessionId) o.onSession(parsed.sessionId)
      if (parsed.model) o.onModel?.(parsed.model)
      if (parsed.result) result = parsed.result
      for (const item of parsed.items) o.put(item)
    })
    proc.on('error', (e) => {
      cleanup()
      reject(
        new Error(
          (e as NodeJS.ErrnoException).code === 'ENOENT'
            ? 'Gemini CLI not found. Install it with `npm i -g @google/gemini-cli` and run `gemini` to sign in, or add a Gemini API key in Settings.'
            : e.message
        )
      )
    })
    proc.on('close', (code) => {
      const trailing = parser.finish(o.signal.aborted)
      for (const item of trailing) o.put(item)
      cleanup()
      if (o.signal.aborted) return reject(new Error('Stopped'))
      if (code !== 0 && !result.ok) return reject(new Error(stderr.trim() || `gemini exited with code ${code}`))
      resolve(result)
    })
    function cleanup() {
      clearTimeout(killTimer)
      o.signal.removeEventListener('abort', onAbort)
      imgs.cleanup()
    }
  })
}
