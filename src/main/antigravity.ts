/**
 * Google models through Antigravity CLI (`agy`), Google's agent CLI for personal Google accounts
 * (Google One, AI Pro, Ultra), which replaced Gemini CLI there. Gemini CLI stays for an API key or a
 * business account (main/gemini.ts). Choo Choo starts the unmodified `agy` in headless mode with the
 * person's own sign-in, which Antigravity's terms allow; it never reads or passes on their tokens.
 * See docs/prd/gemini-orchestrator.md and docs/decisions/0036-local-tool-server.md.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { win32 } from 'node:path'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import type { ChatItem, Effort, Permission } from '@shared/types'
import { killTree } from './processTree'
import { cliSpawnPlan, writeTempImages, type ProviderResult } from './cliProvider'

/** Session ids Choo Choo keeps for an Antigravity conversation start with this, so a Gemini CLI session is never resumed in `agy`. */
export const AGY_SESSION = 'agy:'

export interface AgyRun {
  cwd: string
  prompt: string
  /** `--model` slug; omitted for Antigravity's default. */
  model?: string
  effort: Effort
  readOnly?: boolean
  permission?: Permission
  additionalDirectories?: string[]
  /** Per-session settings (`--settings`, never saved), such as an orchestrator's permission rules. */
  settings?: Record<string, unknown>
  /** An Antigravity conversation id to resume. */
  conversationId?: string
  images: string[]
  env: Record<string, string>
  signal: AbortSignal
  onSession(id: string): void
  onModel?(model: string): void
  onSpawn?(pid: number | undefined): void
  put(item: ChatItem): void
}

export const AGY_KILL_MS = 5000

/**
 * Arguments for `agy -p … --output-format stream-json`. Plan mode reads only. With per-session
 * settings (an orchestrator chat) permissions come from those rules alone; otherwise a workspace
 * edits freely, as Gemini CLI's yolo and Claude Code's bypass do in their own worktree.
 */
export function agyArgs(o: {
  model?: string
  readOnly?: boolean
  permission?: Permission
  additionalDirectories?: string[]
  settings?: Record<string, unknown>
  conversationId?: string
  prompt?: string
}): string[] {
  const args = ['--output-format', 'stream-json']
  if (o.model) args.push('--model', o.model)
  if (o.readOnly) args.push('--mode', 'plan')
  else if (o.settings) {
    // An orchestrator: no mode flag, so the settings' default mode and rules decide. Its own
    // embedded server, so a shared `agy` server already running can't bring other settings.
    args.push('--no-server')
  } else {
    args.push('--mode', 'accept-edits')
    if (o.permission !== 'edits') args.push('--dangerously-skip-permissions')
  }
  for (const d of o.additionalDirectories ?? []) if (d) args.push('--add-dir', d)
  if (o.settings) args.push('--settings', JSON.stringify(o.settings))
  if (o.conversationId) args.push('--conversation', o.conversationId)
  if (o.prompt !== undefined) args.push('-p', o.prompt)
  return args
}

/**
 * Per-session settings for an orchestrator chat on `agy`: Choo Choo's MCP servers and read-only git
 * and gh commands allowed, file writes denied (deny wins over allow), and the folder Choo Choo owns
 * trusted so `agy` loads its `.agents/mcp_config.json`. Headless `agy` soft-denies any other command
 * or action that would need approval, so nothing else runs.
 */
export function agyOrchestratorSettings(o: { dir: string; servers: string[]; auto?: boolean }): Record<string, unknown> {
  return {
    // "" is Antigravity's default mode (ask before edits and commands, so headless soft-denies
    // them). Left out, it would fall back to "auto" where available, which edits on its own.
    // With the Auto setting, Antigravity's auto mode runs what it judges safe; explicit rules still
    // win over the mode (Deny > Ask > Allow), so write_file stays denied.
    agentMode: o.auto ? 'auto' : '',
    toolPermission: 'request-review',
    trustedWorkspaces: [o.dir],
    permissions: {
      allow: [...o.servers.map((s) => `mcp(${s}/*)`), ...READ_ONLY_COMMANDS.map((c) => `command(${c})`)],
      deny: ['write_file(*)', 'unsandboxed(*)', 'execute_url(*)']
    }
  }
}

/**
 * `--model` for a Choo Choo model on `agy`. Antigravity names carry the effort
 * (`gemini-4-neon-medium`, as `agy models` lists them), so the effort goes into the name and no
 * `--effort` flag is passed. Neon comes in low to xhigh; max uses xhigh. The plain "Gemini" entry
 * passes no `--model`, so `agy` uses its own default.
 */
export function agyModel(cliModel: string | undefined, effort: Effort): string | undefined {
  if (!cliModel) return undefined
  const level = effort === 'max' ? 'xhigh' : effort
  return /-(low|medium|high|xhigh)$/.test(cliModel) ? cliModel : `${cliModel}-${level}`
}

/** git subcommands that only read. Not branch, remote, fetch or submodule update, which can change things. */
const GIT_READS = 'status|log|diff|show|rev-parse|rev-list|ls-remote'

/**
 * Commands an orchestrator on `agy` may run without asking: reading repos and PRs, never changing
 * them. `agy` matches a plain target word by word as a prefix, and a `regex:` target token by token,
 * each token anchored; so `git -C <any path> log …` matches the regex rule and `git -C <path> commit`
 * matches nothing and is soft-denied.
 */
export const READ_ONLY_COMMANDS = [
  'cd',
  ...GIT_READS.split('|').map((c) => `git ${c}`),
  'git submodule status',
  `regex:git -C .+ (${GIT_READS})`,
  'regex:git -C .+ submodule status',
  'gh pr view',
  'gh pr list',
  'gh pr diff',
  'gh pr checks',
  'gh issue view',
  'gh issue list'
]

/** `<dir>/.agents/mcp_config.json` for an orchestrator turn: the same servers Gemini CLI gets. */
export function agyMcpConfig(servers: { name: string; command: string; args: string[]; env: Record<string, string>; timeoutMs: number }[]) {
  return {
    mcpServers: Object.fromEntries(servers.map((s) => [s.name, { command: s.command, args: s.args, env: s.env, timeoutSeconds: Math.ceil(s.timeoutMs / 1000) }]))
  }
}

const TOOL_NAMES: Record<string, string> = {
  run_command: 'Bash',
  run_shell_command: 'Bash',
  command: 'Bash',
  view_file: 'Read',
  read_file: 'Read',
  write_to_file: 'Write',
  write_file: 'Write',
  replace_file_content: 'Edit',
  multi_replace_file_content: 'Edit',
  replace: 'Edit',
  edit_file: 'Edit',
  list_dir: 'LS',
  list_directory: 'LS',
  find_by_name: 'Glob',
  glob: 'Glob',
  grep_search: 'Grep',
  search_web: 'WebSearch',
  read_url_content: 'WebFetch'
}
const toolName = (raw: string) => TOOL_NAMES[raw] ?? TOOL_NAMES[raw.toLowerCase()] ?? raw

function toolInput(name: string, params: unknown): unknown {
  if (!params || typeof params !== 'object' || Array.isArray(params)) return params ?? {}
  const rec = params as Record<string, unknown>
  const path = rec.file_path ?? rec.AbsolutePath ?? rec.TargetFile ?? rec.path
  if ((name === 'Read' || name === 'Edit' || name === 'Write') && !rec.file_path && typeof path === 'string') return { ...rec, file_path: path }
  if (name === 'Bash' && typeof rec.CommandLine === 'string') {
    // One copy of the command, not agy's CommandLine beside our command.
    const { CommandLine, ...rest } = rec
    return { ...rest, command: rec.command ?? CommandLine }
  }
  return rec
}

/** A command the orchestrator's rules turned down: agy repeats the whole script; one line says enough. */
const REFUSED = /permission check failed|denied permission|soft-denied|requires approval/i
export const REFUSED_LINE = 'Not allowed in project chats: only single read-only git and gh commands run here.'

const out = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v)).slice(0, 20000)

export interface AgyParsed {
  items: ChatItem[]
  sessionId?: string
  model?: string
  result?: ProviderResult
}

/** Stateful parser for `agy --output-format stream-json` lines (`init`, `step_update`, `result`). */
export function createAgyParser(nextId: () => string = randomUUID) {
  const texts = new Map<number, Extract<ChatItem, { kind: 'assistant' }>>()
  const tools = new Map<number, Extract<ChatItem, { kind: 'tool' }>>()
  let model: string | undefined

  const flush = (): ChatItem[] => {
    const done = [...texts.values()].filter((t) => t.streaming).map((t) => ({ ...t, streaming: false }))
    texts.clear()
    return done
  }

  function feed(ev: any, now = Date.now()): AgyParsed {
    if (!ev || typeof ev !== 'object') return { items: [] }
    if (ev.event === 'init') {
      const init = ev.init ?? ev
      const sessionId = typeof ev.conversation_id === 'string' ? ev.conversation_id : typeof init.conversation_id === 'string' ? init.conversation_id : undefined
      if (typeof init.model === 'string' && init.model) model = init.model
      return { items: [], sessionId, model: typeof init.model === 'string' ? init.model : undefined }
    }
    if (ev.event === 'step_update') {
      const s = ev.step_update ?? ev
      const i = Number(s.step_index ?? -1)
      const sessionId = typeof s.conversation_id === 'string' ? s.conversation_id : undefined
      if (s.step_type === 'agent_response') {
        let t = texts.get(i)
        if (!t) {
          t = { id: nextId(), kind: 'assistant', text: '', streaming: true, ts: now }
          texts.set(i, t)
        }
        if (typeof s.text_delta === 'string') t.text += s.text_delta
        if (s.state === 'DONE') t.streaming = false
        return { items: t.text ? [{ ...t }] : [], sessionId }
      }
      if (s.step_type === 'tool') {
        const info = s.tool_info ?? {}
        let t = tools.get(i)
        if (!t) {
          const name = toolName(String(s.tool_name ?? info.name ?? 'Tool'))
          t = { id: `agy-${i}-${nextId()}`, kind: 'tool', name, input: toolInput(name, info.parameters), ts: now }
          tools.set(i, t)
        }
        if (s.state === 'DONE' || info.output !== undefined || info.error) {
          const err = info.error ? out(info.error.message ?? info.error) : ''
          t.result = err && REFUSED.test(err) ? REFUSED_LINE : err || out(info.output)
          t.isError = !!info.error
        }
        return { items: [...flush(), { ...t }], sessionId }
      }
      return { items: [], sessionId }
    }
    if (ev.event === 'result') {
      const r = ev.result && typeof ev.result === 'object' ? ev.result : ev
      const items = flush()
      const ok = r.status === 'SUCCESS' || (!r.error && r.status !== 'ERROR' && r.status !== 'CANCELED' && r.status !== 'INTERRUPTED' && r.status !== 'INVALID')
      if (!ok) items.push({ id: `err-${now}`, kind: 'error', text: String((typeof r.error === 'object' && r.error ? r.error.message : r.error) || `Antigravity stopped (${r.status ?? 'error'})`), ts: now })
      const u = r.usage as { input_tokens?: number; output_tokens?: number } | undefined
      return {
        items,
        sessionId: typeof r.conversation_id === 'string' ? r.conversation_id : undefined,
        result: { ok, usage: u ? { input_tokens: u.input_tokens, output_tokens: u.output_tokens } : undefined, model, durationMs: typeof r.duration_seconds === 'number' ? r.duration_seconds * 1000 : undefined }
      }
    }
    return { items: [] }
  }

  function finish(aborted = false): ChatItem[] {
    const items = flush()
    if (aborted)
      for (const t of tools.values())
        if (t.result === undefined) {
          t.result = 'Stopped'
          t.isError = true
          items.push({ ...t })
        }
    return items
  }

  return { feed, finish }
}

export const AGY_MISSING =
  'Google models need Antigravity CLI or Gemini CLI. With a personal Google account, install Antigravity CLI (antigravity.google) and run `agy login`. With a Gemini API key or a business account, use Gemini CLI: `npm i -g @google/gemini-cli`.'

/** Whether `agy` is installed (on PATH or a usual install folder). */
export function agyInstalled(env: Record<string, string | undefined> = process.env, exists: (p: string) => boolean = existsSync, platform: NodeJS.Platform = process.platform): boolean {
  if (platform !== 'win32') return cliSpawnPlan('agy', [], { env, exists, platform }).file !== 'agy'
  const dirs = (env.PATH ?? env.Path ?? '').split(';').filter(Boolean)
  if (env.LOCALAPPDATA) dirs.push(win32.join(env.LOCALAPPDATA, 'Programs', 'agy'))
  return dirs.some((d) => ['agy.exe', 'agy.cmd', 'agy.bat'].some((n) => exists(win32.join(d, n))))
}

/** Runs one `agy` turn. Resolves with usage when it completes; rejects on failure or abort. */
export function runAgy(o: AgyRun): Promise<ProviderResult> {
  const imgs = writeTempImages('choo-agy-', o.images)
  const prompt = imgs.paths.length ? `${o.prompt}\n\n${imgs.paths.map((p) => `@${p}`).join(' ')}` : o.prompt
  const dirs = [...(o.additionalDirectories ?? []), ...(imgs.paths.length ? [imgs.dir] : [])]
  return new Promise((resolve, reject) => {
    // A Windows .cmd shim can't carry a multi-line prompt through cmd.exe: send it on stdin.
    const win = process.platform === 'win32'
    const args = agyArgs({ model: o.model, readOnly: o.readOnly, permission: o.permission, additionalDirectories: dirs, settings: o.settings, conversationId: o.conversationId, prompt: win ? undefined : prompt })
    const env = { ...process.env, ...o.env }
    const plan = cliSpawnPlan('agy', args, { env })
    const proc = spawn(plan.file, plan.args, { cwd: o.cwd, env, stdio: [win ? 'pipe' : 'ignore', 'pipe', 'pipe'], shell: plan.shell, windowsHide: true })
    if (win) {
      proc.stdin?.on('error', () => {})
      proc.stdin?.end(prompt)
    }
    let stderr = ''
    let result: ProviderResult = { ok: false }
    const parser = createAgyParser()
    o.onSpawn?.(proc.pid)
    let killTimer: ReturnType<typeof setTimeout> | undefined
    const onAbort = () => {
      if (plan.shell) return void killTree(proc.pid)
      proc.kill('SIGINT')
      killTimer = setTimeout(() => proc.kill('SIGKILL'), AGY_KILL_MS)
    }
    o.signal.addEventListener('abort', onAbort)
    proc.stderr!.on('data', (d) => (stderr = (stderr + d).slice(-4000)))
    createInterface({ input: proc.stdout! }).on('line', (line) => {
      let ev: unknown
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
      reject(new Error((e as NodeJS.ErrnoException).code === 'ENOENT' ? AGY_MISSING : e.message))
    })
    proc.on('close', (code) => {
      for (const item of parser.finish(o.signal.aborted)) o.put(item)
      cleanup()
      if (o.signal.aborted) return reject(new Error('Stopped'))
      if (code !== 0 && !result.ok) return reject(new Error(stderr.trim() || `agy exited with code ${code}`))
      resolve(result)
    })
    function cleanup() {
      clearTimeout(killTimer)
      o.signal.removeEventListener('abort', onAbort)
      imgs.cleanup()
    }
  })
}
