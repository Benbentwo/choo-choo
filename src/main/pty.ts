import type * as Pty from 'node-pty'
import { homedir } from 'node:os'
import { argvShell, interactiveShell, scriptEnv, scriptShell } from './shell'

type Out = (id: string, data: string) => void
type Exit = (id: string, code: number) => void

const MAX_BUFFER = 256 * 1024

/** Watches every terminal's output and closing (Run in terminal reads its markers from here). */
export interface Tap {
  data(id: string, data: string): void
  closed(id: string): void
}
let tap: Tap | null = null
export function setTap(t: Tap) {
  tap = t
}

// Loaded lazily so a broken native build disables terminals instead of the whole app.
let ptyMod: typeof Pty | null = null
function loadPty(): typeof Pty {
  return (ptyMod ??= require('node-pty') as typeof Pty)
}

interface Term {
  proc: Pty.IPty | null
  buffer: string
  /** Script terminals keep their output after the process exits. */
  keepOnExit: boolean
  shell: string
  startedAt: number
  /** Resolves when the process first prints (its shell is up). */
  ready: Promise<void>
}

const terms = new Map<string, Term>()

/**
 * Starts a shell (or `command` through the login shell) unless one is already alive under this id.
 * Returns the scrollback so a remounted view can replay it.
 */
export function create(
  id: string,
  cwd: string,
  env: Record<string, string>,
  onData: Out,
  onExit: Exit,
  command?: string | string[],
  banner = ''
): string {
  const existing = terms.get(id)
  if (existing?.proc) return existing.buffer
  // A string runs through the script shell; an argument list (claude handoffs on Windows) runs as is.
  const shell = Array.isArray(command) ? argvShell(command) : command ? scriptShell(command) : interactiveShell()
  let markReady = () => {}
  const t: Term = { proc: null, buffer: '', keepOnExit: !!command, shell: shell.file, startedAt: Date.now(), ready: new Promise<void>((r) => (markReady = r)) }
  const push = (d: string) => {
    t.buffer = (t.buffer + d).slice(-MAX_BUFFER)
    onData(id, d)
  }
  terms.set(id, t)
  if (banner) push(banner)
  try {
    t.proc = loadPty().spawn(shell.file, shell.args, {
      name: 'xterm-256color',
      cols: 100,
      rows: 30,
      cwd: cwd || homedir(),
      env: { ...(process.env as Record<string, string>), ...(typeof command === 'string' ? scriptEnv() : {}), ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
    })
  } catch (e) {
    push(`\x1b[31mTerminal unavailable: ${(e as Error).message}\x1b[0m\r\n`)
    return t.buffer
  }
  const proc = t.proc
  proc.onData((d) => {
    markReady()
    push(d)
    tap?.data(id, d)
  })
  proc.onExit(({ exitCode }) => {
    markReady()
    if (terms.get(id) !== t) return // replaced by a newer process
    t.proc = null
    tap?.closed(id)
    if (t.keepOnExit) push(`\r\n\x1b[2m[exited with code ${exitCode}]\x1b[0m\r\n`)
    else terms.delete(id)
    onExit(id, exitCode)
  })
  return banner ? t.buffer : ''
}

/** Scrollback for an existing terminal, without starting anything. */
export function attach(id: string): string {
  return terms.get(id)?.buffer ?? ''
}

export function write(id: string, data: string) {
  terms.get(id)?.proc?.write(data)
}

export function resize(id: string, cols: number, rows: number) {
  if (cols > 0 && rows > 0) terms.get(id)?.proc?.resize(cols, rows)
}

export function kill(id: string) {
  const t = terms.get(id)
  terms.delete(id)
  t?.proc?.kill()
  if (t) tap?.closed(id)
}

/** Waits until a terminal's shell has printed something (its prompt), up to `timeoutMs`. */
export async function whenReady(id: string, timeoutMs = 4000) {
  const t = terms.get(id)
  if (!t) return
  await Promise.race([t.ready, new Promise((r) => setTimeout(r, timeoutMs))])
}

/** The terminal's last line of output (its prompt while it waits for input). */
export function lastLine(id: string): string {
  const b = terms.get(id)?.buffer ?? ''
  return b.slice(b.lastIndexOf('\n') + 1)
}

/** When a terminal's process started (0 if there is none). */
export function startedAt(id: string): number {
  return terms.get(id)?.startedAt ?? 0
}

/** The program a terminal started (its shell for an interactive terminal). */
export function shellOf(id: string): string {
  return terms.get(id)?.shell ?? ''
}

/**
 * True when something other than the shell is in front (the person is running a program), so
 * typing a command there would go to that program. Windows can't tell; it says not busy.
 */
export function hasForegroundProgram(id: string): boolean {
  const t = terms.get(id)
  if (!t?.proc || process.platform === 'win32') return false
  const base = (p: string) => p.split(/[\\/]/).pop()!.replace(/^-/, '').toLowerCase()
  let fg = ''
  try {
    fg = t.proc.process
  } catch {
    return false
  }
  return !!fg && base(fg) !== base(t.shell)
}

export function isAlive(id: string) {
  return !!terms.get(id)?.proc
}

export function killPrefix(prefix: string) {
  for (const id of [...terms.keys()]) if (id.startsWith(prefix)) kill(id)
}

export function killAll() {
  for (const id of [...terms.keys()]) kill(id)
}
