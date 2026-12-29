/**
 * Claude Duet dispatcher: a long-lived `claude remote-control` session that Claude Duet (or
 * claude.ai/code, or the Claude app) can talk to, with a small set of Choo Choo tools. See
 * shared/duet.ts for the tools and docs/prd/claude-duet.md for the design.
 *
 * Two parts, both local:
 * - A socket (a named pipe on Windows) that answers MCP for the dispatcher's `choo-choo` server.
 *   It lives in a folder only this user can open, and every connection must send a token first.
 * - The dispatcher itself: the official `claude` binary in a terminal, restarted if it exits.
 *   Remote Control connects out to Anthropic under the person's sign-in; nothing listens online.
 */
import { cleanOutput } from '@shared/runInTerminal'
import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import {
  BRIDGE_SCRIPT,
  DUET_TERMINAL_ID,
  dispatcherArgs,
  dispatcherEnv,
  dispatcherInstructions,
  dispatcherSettings,
  handleRpc,
  lastWords,
  launchKey,
  signedOut,
  lineReader,
  mcpConfig,
  restartDelay,
  sameSecret,
  type DispatcherLaunch,
  type DuetHost,
  type DuetStatus,
  type RpcRequest
} from '@shared/duet'
import * as pty from './pty'
import { shellQuote } from './shell'
import { claudeCommand, claudeLine, findSessionUrl } from './remote'

export interface Runtime {
  /** Folder for the dispatcher's files and socket. */
  dir: string
  /** How to run the bridge: a Node binary and any env it needs (Electron as Node). */
  node: string
  nodeEnv: Record<string, string>
  version: string
  host: DuetHost
  /** Mode, model and effort from Settings, read on every launch. */
  launch: () => DispatcherLaunch
  onData: (id: string, d: string) => void
  onExit: (id: string, code: number) => void
  changed: () => void
}

let rt: Runtime | null = null
let server: Server | null = null
let token = ''
let status: DuetStatus = { state: 'off', terminalId: DUET_TERMINAL_ID, restarts: 0 }
let restartTimer: NodeJS.Timeout | null = null
let failures = 0
let startedAt = 0
const sockets = new Set<Socket>()
/** The dispatcher when it runs without a terminal (see launch). */
let child: ChildProcess | null = null

export const duetStatus = (): DuetStatus => status

function setStatus(patch: Partial<DuetStatus>) {
  status = { ...status, ...patch }
  rt?.changed()
}

/**
 * Where the socket lives. Windows uses a named pipe. A Unix socket path must stay under about 100
 * bytes, so a long app folder falls back to a fresh private folder in the temp dir.
 */
export function socketPath(dir: string, tok: string, platform = process.platform): string {
  if (platform === 'win32') return `\\\\.\\pipe\\choo-choo-duet-${tok.slice(0, 16)}`
  const near = join(dir, 'choo.sock')
  if (Buffer.byteLength(near) <= 100) return near
  // mkdtemp makes the folder with mode 0700.
  return join(mkdtempSync(join(tmpdir(), 'choo-duet-')), 's.sock')
}

function serve(r: Runtime, path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const s = createServer((sock) => {
      sockets.add(sock)
      sock.setEncoding('utf8')
      let authed = false
      let queue = Promise.resolve()
      const reply = (msg: unknown) => {
        if (!sock.destroyed) sock.write(`${JSON.stringify(msg)}\n`)
      }
      const read = lineReader((line) => {
        let msg: unknown
        try {
          msg = JSON.parse(line)
        } catch {
          return reply({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
        }
        if (!authed) {
          // The first line must be the token from .mcp.json; anything else closes the connection.
          authed = sameSecret(String((msg as { auth?: unknown })?.auth ?? ''), token)
          if (!authed) sock.destroy()
          return
        }
        // One at a time, in order: a tool call may wait on an approval prompt.
        queue = queue.then(async () => {
          const out = await handleRpc(msg as RpcRequest, r.host, r.version).catch((e) => ({ jsonrpc: '2.0', id: (msg as RpcRequest)?.id ?? null, error: { code: -32603, message: (e as Error).message } }))
          if (out) reply(out)
        })
      })
      sock.on('data', (d: string) => {
        try {
          read(d)
        } catch {
          sock.destroy()
        }
      })
      sock.on('close', () => sockets.delete(sock))
      sock.on('error', () => sock.destroy())
    })
    s.once('error', reject)
    s.listen(path, () => {
      s.off('error', reject)
      if (process.platform !== 'win32') chmodSync(path, 0o600)
      server = s
      resolve()
    })
  })
}

/** The dispatcher's working folder (instructions and MCP config); its settings file sits next to it. */
const workDir = (r: Runtime) => join(r.dir, 'session')
const settingsFile = (r: Runtime) => join(r.dir, 'settings.json')

/** Writes the dispatcher's files: instructions, MCP bridge and permissions. Rewritten on every start; the settings file on every launch. */
function writeFiles(r: Runtime, sock: string) {
  const work = workDir(r)
  mkdirSync(work, { recursive: true, mode: 0o700 })
  if (process.platform !== 'win32') chmodSync(r.dir, 0o700)
  const bridge = join(r.dir, 'choo-bridge.cjs')
  writeFileSync(bridge, BRIDGE_SCRIPT)
  writeFileSync(join(work, 'CLAUDE.md'), dispatcherInstructions())
  writeFileSync(join(work, '.mcp.json'), `${JSON.stringify(mcpConfig({ node: r.node, nodeEnv: r.nodeEnv, bridge, socket: sock, token }), null, 2)}\n`, { mode: 0o600 })
}

let launchedWith = ''

// Questions Claude Code asks in the terminal before Remote Control connects.
const ASKING = /trust (this|the files)|Enable Remote Control\?|Do you trust|\(y\/n\)/i

function launch() {
  const r = rt
  if (!r) return
  const how = r.launch()
  launchedWith = launchKey(how)
  writeFileSync(settingsFile(r), `${JSON.stringify(dispatcherSettings(how), null, 2)}\n`)
  const args = dispatcherArgs(settingsFile(r), how)
  const command = claudeLine([claudeCommand(), ...args])
  let seen = ''
  let tail = ''
  let found = false
  startedAt = Date.now()
  setStatus({ state: 'starting', url: undefined, error: undefined })
  const onData = (i: string, d: string) => {
    r.onData(i, d)
    tail = (tail + d).slice(-4000)
    if (found) return
    seen = (seen + d).slice(-8000)
    const url = findSessionUrl(seen)
    if (url) {
      found = true
      failures = 0
      setStatus({ state: 'connected', url, error: undefined })
    } else if (status.state !== 'waiting' && ASKING.test(seen.slice(-600))) setStatus({ state: 'waiting', error: 'Claude Code is asking something. Answer it in the terminal below.' })
  }
  const onExit = (i: string, code: number) => {
    child = null
    r.onExit(i, code)
    if (!rt) return
    const next = restartDelay(failures, Date.now() - startedAt)
    const said = lastWords(cleanOutput(tail))
    const out = cleanOutput(tail)
    const why = signedOut(out)
      ? ' Claude Code isn\'t signed in: run `claude auth login` in Terminal.'
      : said
        ? ` Claude Code said: "${said}"`
        : ''
    if (!next) {
      setStatus({ state: 'stopped', url: undefined, error: `The dispatcher keeps stopping (last exit code ${code}).${why} Check the terminal below, then turn it off and on again.` })
      return
    }
    failures = next.failures
    setStatus({ state: 'starting', url: undefined, error: `Stopped (exit code ${code}).${why} Starting again in ${Math.round(next.delay / 1000)}s.`, restarts: status.restarts + 1 })
    restartTimer = setTimeout(() => {
      restartTimer = null
      launch()
    }, next.delay)
  }
  // Remote Control needs the claude.ai sign-in; an API key would stop it from starting.
  const env = { ...dispatcherEnv(how), ANTHROPIC_API_KEY: '' }
  killProcess()
  pty.create(DUET_TERMINAL_ID, workDir(r), env, onData, onExit, command, `\x1b[2m$ claude ${args.map(shellQuote).join(' ')}\x1b[0m\r\n`)
  if (pty.isAlive(DUET_TERMINAL_ID)) return
  // No terminal support (a broken node-pty build): run it without one. Its questions can't be
  // answered here then, so say how.
  pty.kill(DUET_TERMINAL_ID)
  try {
    const c = spawn(claudeCommand(), args, { cwd: workDir(r), env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    child = c
    c.stdout.setEncoding('utf8').on('data', (d: string) => onData(DUET_TERMINAL_ID, d))
    c.stderr.setEncoding('utf8').on('data', (d: string) => onData(DUET_TERMINAL_ID, d))
    c.on('error', (e) => setStatus({ state: 'stopped', error: `Couldn't start Claude Code: ${e.message}` }))
    c.on('exit', (code) => child === c && onExit(DUET_TERMINAL_ID, code ?? 1))
    setTimeout(() => {
      if (child === c && status.state === 'starting' && !status.error)
        setStatus({ error: 'No terminal is available, so Claude Code\'s first-run questions can\'t be answered here. If it stays on Starting, run `claude remote-control` once in Terminal.' })
    }, 20_000)
  } catch (e) {
    setStatus({ state: 'stopped', error: `Couldn't start Claude Code: ${(e as Error).message}` })
  }
}

function killProcess() {
  pty.kill(DUET_TERMINAL_ID)
  const c = child
  child = null
  if (c && c.exitCode === null) c.kill()
}

/** Turns the dispatcher on: socket, files, then `claude remote-control`. Safe to call again. */
export async function start(r: Runtime) {
  if (rt) return
  rt = r
  failures = 0
  token = randomBytes(32).toString('base64url')
  status = { state: 'starting', terminalId: DUET_TERMINAL_ID, restarts: 0 }
  try {
    mkdirSync(r.dir, { recursive: true, mode: 0o700 })
    const sock = socketPath(r.dir, token)
    if (process.platform !== 'win32' && existsSync(sock)) rmSync(sock, { force: true })
    await serve(r, sock)
    writeFiles(r, sock)
  } catch (e) {
    rt = null
    stopServer()
    status = { state: 'stopped', terminalId: DUET_TERMINAL_ID, restarts: 0, error: `Couldn't start: ${(e as Error).message}` }
    r.changed()
    return
  }
  launch()
}

function stopServer() {
  for (const s of sockets) s.destroy()
  sockets.clear()
  server?.close()
  server = null
}

/** Turns it off: stops the dispatcher and closes the socket. */
export function stop() {
  const r = rt
  rt = null
  if (restartTimer) clearTimeout(restartTimer)
  restartTimer = null
  killProcess()
  stopServer()
  token = ''
  status = { state: 'off', terminalId: DUET_TERMINAL_ID, restarts: 0 }
  r?.changed()
}

/** Starts or stops to match the setting, and restarts it when its mode, model or effort changed. */
export async function apply(enabled: boolean, make: () => Runtime) {
  if (enabled && !rt) await start(make())
  else if (!enabled && rt) stop()
  else if (enabled && rt && launchedWith && launchKey(rt.launch()) !== launchedWith) restart()
}

/** Restarts the dispatcher now, for the Restart button. */
export function restart() {
  if (!rt) return
  if (restartTimer) clearTimeout(restartTimer)
  restartTimer = null
  failures = 0
  launch()
}
