import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TerminalRun } from '@shared/types'
import { CaptureParser, HeadTail, resultMessage, shellKindOf, wrapCommand, type RunEnd } from '@shared/runInTerminal'

/**
 * Commands Claude suggested that the person ran in a workspace terminal with Run. Each run's
 * output is read between the markers its wrapper prints, so only that command is captured; what
 * the person types in the same terminal is never read. When it ends the output goes to the chat.
 */

interface Active {
  run: TerminalRun
  parser: CaptureParser
  out: HeadTail
  scriptPath: string
  /** The terminal's last line before the run was typed: its prompt, dropped from the end of an interrupted capture. */
  prompt: string
  /** Set after Ctrl-C: ends the capture unless the end marker arrives first. */
  interruptTimer?: ReturnType<typeof setTimeout>
}

export interface Deps {
  /** Starts the terminal if needed; resolves once its shell is ready for input. */
  ensureTerminal(terminalId: string, workspaceId: string): Promise<void>
  write(terminalId: string, data: string): void
  shellPath(terminalId: string): string
  /** The last line the terminal printed (its prompt while it waits for input). */
  lastLine(terminalId: string): string
  /** Sends the result to the chat the command came from. */
  sendResult(chatId: string, text: string): void
  changed(run: TerminalRun): void
}

/**
 * Where run scripts are written; workspace terminals get it as `CHOO_CHOO_RUNS`. A fresh private
 * (0700) folder per app run: a fixed name in a shared /tmp could be made first by another user,
 * who could then swap a script before the shell sources it.
 */
let dir = ''
export function runDir(): string {
  if (!dir) dir = mkdtempSync(join(tmpdir(), 'choo-choo-runs-'))
  return dir
}
/** After Ctrl-C, how long to wait for the command to finish printing before sending what's there. */
const INTERRUPT_GRACE_MS = 1500
/** Finished runs kept so code blocks can show their status. */
const KEEP_FINISHED = 200

const active = new Map<string, Active>() // by terminal id
const runs = new Map<string, TerminalRun>() // by run id
let deps: Deps | null = null

export function init(d: Deps) {
  deps = d
}

export function list(): TerminalRun[] {
  return [...runs.values()]
}

/** True while a Claude command is being captured in this terminal. */
export function isCapturing(terminalId: string): boolean {
  return active.has(terminalId)
}

export async function start(opts: { terminalId: string; workspaceId: string; chatId: string; itemId: string; command: string }): Promise<TerminalRun> {
  const d = deps!
  if (active.has(opts.terminalId)) throw new Error('Claude is already running a command in this terminal')
  const command = opts.command.replace(/\r\n/g, '\n').replace(/\n+$/, '')
  if (!command.trim()) throw new Error('Nothing to run')
  await d.ensureTerminal(opts.terminalId, opts.workspaceId)
  const id = randomUUID()
  const nonce = id.replace(/-/g, '').slice(0, 16)
  const run: TerminalRun = {
    id,
    terminalId: opts.terminalId,
    workspaceId: opts.workspaceId,
    chatId: opts.chatId,
    itemId: opts.itemId,
    command,
    status: 'running',
    startedAt: Date.now()
  }
  const { script, typed, file } = wrapCommand(command, nonce, shellKindOf(d.shellPath(opts.terminalId)))
  const scriptPath = join(runDir(), file)
  writeFileSync(scriptPath, script, { mode: 0o600 })
  active.set(opts.terminalId, { run, parser: new CaptureParser(nonce), out: new HeadTail(), scriptPath, prompt: d.lastLine(opts.terminalId) })
  remember(run)
  d.changed(run)
  d.write(opts.terminalId, typed)
  return run
}

/** Every byte a terminal prints passes through here. */
export function onData(terminalId: string, data: string) {
  const a = active.get(terminalId)
  if (!a) return
  for (const ev of a.parser.push(data)) {
    if (ev.kind === 'output') a.out.push(ev.data)
    else if (ev.kind === 'end') finish(terminalId, 'exit', ev.exitCode)
  }
}

/** Input the person typed into a terminal. Ctrl-C ends a capture with whatever it has. */
export function onInput(terminalId: string, data: string) {
  const a = active.get(terminalId)
  if (!a || !data.includes('\x03') || a.interruptTimer) return
  // A command that handles Ctrl-C itself can still finish and report its exit code within the grace period.
  a.interruptTimer = setTimeout(() => finish(terminalId, 'interrupted', null), INTERRUPT_GRACE_MS)
}

/** The terminal's shell exited or the tab was closed. */
export function onClosed(terminalId: string) {
  if (active.has(terminalId)) finish(terminalId, 'closed', null)
}

/**
 * The app is quitting, or a workspace is being archived or deleted: drop its captures without
 * sending anything, so teardown never starts a Claude turn. Call before killing the terminals.
 */
export function abandon(prefix = '') {
  for (const [tid, a] of [...active]) {
    if (!tid.startsWith(prefix)) continue
    active.delete(tid)
    if (a.interruptTimer) clearTimeout(a.interruptTimer)
    rmSync(a.scriptPath, { force: true })
    const run: TerminalRun = { ...a.run, status: 'closed', endedAt: Date.now() }
    remember(run)
    deps?.changed(run)
  }
  if (!prefix && dir) {
    rmSync(dir, { recursive: true, force: true })
    dir = ''
  }
}

/** "Send output so far": stop waiting, send what's there, and leave the command running. */
export function detach(runId: string) {
  for (const [tid, a] of active) if (a.run.id === runId) return finish(tid, 'detached', null)
}

function finish(terminalId: string, end: RunEnd, exitCode: number | null) {
  const a = active.get(terminalId)
  if (!a) return
  active.delete(terminalId)
  if (a.interruptTimer) clearTimeout(a.interruptTimer)
  const run: TerminalRun = { ...a.run, status: end === 'exit' ? 'done' : end, exitCode: exitCode ?? undefined, endedAt: Date.now() }
  rmSync(a.scriptPath, { force: true })
  remember(run)
  deps!.changed(run)
  try {
    deps!.sendResult(run.chatId, resultMessage(run.command, a.out.text(), end, exitCode, a.prompt))
    run.sent = true
  } catch (e) {
    run.error = (e as Error).message
  }
  remember(run)
  deps!.changed(run)
}

function remember(run: TerminalRun) {
  runs.delete(run.id)
  runs.set(run.id, run)
  while (runs.size > KEEP_FINISHED) runs.delete(runs.keys().next().value!)
}
