import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { ChatItem, Effort } from '@shared/types'
import { killTree } from './processTree'
import { cliSpawnPlan, writeTempImages, type ProviderResult } from './cliProvider'

export interface CodexRun {
  cwd: string
  prompt: string
  /** Optional `-m <model>` value (e.g. `gpt-6.3-astra` for Astra). Omitted for Codex CLI's default model. */
  model?: string
  effort: Effort
  /** Plan mode: read-only sandbox, no edits. */
  readOnly?: boolean
  /** Extra directories the agent may read and edit (`--add-dir`). */
  additionalDirectories?: string[]
  threadId?: string
  images: string[]
  env: Record<string, string>
  signal: AbortSignal
  onThread(id: string): void
  onModel?(model: string): void
  /** Gets the Codex process id, so a stop that hangs can kill it. */
  onSpawn?(pid: number | undefined): void
  put(item: ChatItem): void
}

/** How long Codex gets to stop after Ctrl-C before it is killed. */
export const CODEX_KILL_MS = 5000

/** Codex has no "max" effort; its highest is xhigh. */
export function codexEffort(e: Effort): string {
  return e === 'max' ? 'xhigh' : e
}

/** Arguments for `codex exec --json`, resuming a thread when we have one. Runtime flags go before `resume`. */
export function codexArgs(o: {
  cwd: string
  model?: string
  effort: Effort
  readOnly?: boolean
  additionalDirectories?: string[]
  threadId?: string
  imagePaths: string[]
  prompt: string
}): string[] {
  const args = [
    'exec',
    '--json',
    '--skip-git-repo-check',
    // Same trust model as the Claude agents: unattended inside an isolated worktree.
    ...(o.readOnly ? ['-s', 'read-only'] : ['--dangerously-bypass-approvals-and-sandbox']),
    '-C',
    o.cwd,
    '-c',
    `model_reasoning_effort="${codexEffort(o.effort)}"`
  ]
  if (o.model) args.push('-m', o.model)
  for (const dir of o.additionalDirectories ?? []) if (dir) args.push('--add-dir', dir)
  if (o.threadId) args.push('resume', o.threadId)
  for (const p of o.imagePaths) args.push('-i', p)
  args.push(o.prompt)
  return args
}

/** Maps one `codex exec --json` event to a chat item, or null when it has nothing to show. */
export function codexItem(ev: any, now = Date.now()): ChatItem | null {
  const item = ev?.item
  if (ev?.type === 'turn.failed') return { id: `err-${now}`, kind: 'error', text: ev.error?.message ?? 'Codex turn failed', ts: now }
  if (ev?.type === 'error') return { id: `err-${now}`, kind: 'error', text: ev.message ?? 'Codex error', ts: now }
  if (!item || !['item.started', 'item.updated', 'item.completed'].includes(ev.type)) return null
  const done = ev.type === 'item.completed'
  switch (item.type) {
    case 'agent_message':
      return { id: item.id, kind: 'assistant', text: item.text ?? '', streaming: !done, ts: now }
    case 'command_execution':
      return {
        id: item.id,
        kind: 'tool',
        name: 'Bash',
        input: { command: item.command },
        result: done || item.status !== 'in_progress' ? (item.aggregated_output ?? '') : undefined,
        isError: item.status === 'failed' || (item.exit_code != null && item.exit_code !== 0),
        ts: now
      }
    case 'file_change':
      return {
        id: item.id,
        kind: 'tool',
        name: 'Edit',
        input: { file_path: (item.changes ?? []).map((c: { path: string }) => c.path).join(', '), changes: item.changes },
        result: done ? (item.status === 'failed' ? 'Patch failed' : 'Applied') : undefined,
        isError: item.status === 'failed',
        ts: now
      }
    case 'mcp_tool_call':
      return {
        id: item.id,
        kind: 'tool',
        name: `${item.server}.${item.tool}`,
        input: item.arguments,
        result: done ? JSON.stringify(item.result?.content ?? item.error?.message ?? '') : undefined,
        isError: !!item.error,
        ts: now
      }
    case 'web_search':
      return { id: item.id, kind: 'tool', name: 'WebSearch', input: { query: item.query }, result: done ? '' : undefined, ts: now }
    case 'todo_list':
      return {
        id: item.id,
        kind: 'tool',
        name: 'TodoWrite',
        input: item.items,
        result: (item.items ?? []).map((t: { text: string; completed: boolean }) => `${t.completed ? '✓' : '○'} ${t.text}`).join('\n'),
        ts: now
      }
    case 'error':
      return { id: item.id, kind: 'error', text: item.message, ts: now }
    default:
      return null
  }
}

/** Runs one Codex CLI turn (Codex or Astra). Resolves with usage when the turn completes; rejects on failure or abort. */
export function runCodex(o: CodexRun): Promise<ProviderResult> {
  const imgs = writeTempImages('choo-codex-', o.images)

  return new Promise((resolve, reject) => {
    // On Windows codex is an npm .cmd shim run through cmd.exe, which can't carry a multi-line
    // prompt: pass "-" and send the prompt on stdin instead.
    const win = process.platform === 'win32'
    const args = codexArgs({
      cwd: o.cwd,
      model: o.model,
      effort: o.effort,
      readOnly: o.readOnly,
      additionalDirectories: o.additionalDirectories,
      threadId: o.threadId,
      imagePaths: imgs.paths,
      prompt: win ? '-' : o.prompt
    })
    const env = { ...process.env, ...o.env }
    const plan = cliSpawnPlan('codex', args, { env })
    const proc = spawn(plan.file, plan.args, {
      cwd: o.cwd,
      env,
      stdio: [win ? 'pipe' : 'ignore', 'pipe', 'pipe'],
      shell: plan.shell,
      windowsHide: true
    })
    if (win) {
      proc.stdin?.on('error', () => {})
      proc.stdin?.end(o.prompt)
    }
    let stderr = ''
    let result: ProviderResult = { ok: false }
    let seenModel = o.model
    o.onSpawn?.(proc.pid)
    let killTimer: ReturnType<typeof setTimeout> | undefined
    const onAbort = () => {
      // Through cmd.exe the pid is the shell's, so end the whole tree.
      if (plan.shell) return void killTree(proc.pid)
      proc.kill('SIGINT')
      // Codex ignored Ctrl-C: kill it.
      killTimer = setTimeout(() => proc.kill('SIGKILL'), CODEX_KILL_MS)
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
      if (ev.type === 'thread.started' && ev.thread_id) o.onThread(ev.thread_id)
      if (typeof ev.model === 'string' && ev.model) {
        seenModel = ev.model
        o.onModel?.(ev.model)
      }
      if (ev.type === 'turn.completed') result = { ok: true, usage: ev.usage, model: seenModel }
      const item = codexItem(ev)
      if (item) o.put(item)
    })
    proc.on('error', (e) => {
      cleanup()
      reject(
        new Error(
          (e as NodeJS.ErrnoException).code === 'ENOENT'
            ? 'Codex CLI not found. Install it with `npm i -g @openai/codex` and run `codex login`, or add an OpenAI API key in Settings.'
            : e.message
        )
      )
    })
    proc.on('close', (code) => {
      cleanup()
      if (o.signal.aborted) return reject(new Error('Stopped'))
      if (code !== 0 && !result.ok) return reject(new Error(stderr.trim() || `codex exited with code ${code}`))
      resolve(result)
    })
    function cleanup() {
      clearTimeout(killTimer)
      o.signal.removeEventListener('abort', onAbort)
      imgs.cleanup()
    }
  })
}
