/**
 * Runs Choo Choo's local tool server (see shared/localMcp.ts): one socket (a named pipe on
 * Windows) in a folder only this user can open. Every connection sends a token first; the token
 * picks the toolset. Tokens for orchestrator chats live for one turn; the token for other apps
 * lives in a file next to the socket and is replaced with Reset.
 */
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { createServer as createHttpServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lineReader, sameSecret, type RpcRequest } from '@shared/duet'
import { handleToolsetRpc, LOCAL_BRIDGE_SCRIPT, type Toolset } from '@shared/localMcp'

let dir = ''
let version = '0.0.0'
let runtime = process.execPath
let server: Server | null = null
let starting: Promise<string> | null = null
let sockPath = ''
const sets = new Map<string, Toolset>()
/** Open connections and the token each one signed in with. */
const sockets = new Map<Socket, string>()

/** Closes the connections that signed in with a token. */
function cutOff(token: string) {
  for (const [sock, tok] of sockets) if (tok === token) sock.destroy()
}

/** `runtime`: the binary that runs the bridge as plain Node (Choo Choo's own Electron, with ELECTRON_RUN_AS_NODE). */
export function configure(o: { dir: string; version: string; runtime?: string }) {
  dir = o.dir
  version = o.version
  if (o.runtime) runtime = o.runtime
}

/**
 * Where the socket lives. A Unix socket path must stay under about 100 bytes, so a long app folder
 * falls back to a private folder in the temp dir.
 */
export function socketPath(base: string, platform = process.platform, unique = randomBytes(8).toString('hex')): string {
  if (platform === 'win32') return `\\\\.\\pipe\\choo-choo-mcp-${unique}`
  const near = join(base, 'mcp.sock')
  if (Buffer.byteLength(near) <= 100) return near
  return join(mkdtempSync(join(tmpdir(), 'choo-mcp-')), 's.sock')
}

/** Folder for the server's files. */
export const dataDir = () => {
  if (!dir) throw new Error('Local tool server is not configured')
  return dir
}

/** The bridge script's path; written when the server starts. */
export const bridgePath = () => join(dir, 'choo-bridge.cjs')
/**
 * The command MCP clients run: a small script that starts the bridge on Choo Choo's own runtime as
 * Node. ELECTRON_RUN_AS_NODE is set inside the script because clients such as Gemini CLI refuse it
 * in a server's env.
 */
export const launcherPath = () => join(dir, process.platform === 'win32' ? 'choo-bridge.cmd' : 'choo-bridge')

export function launcherScript(o: { runtime: string; bridge: string; platform?: NodeJS.Platform }): string {
  if ((o.platform ?? process.platform) === 'win32') return `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${o.runtime}" "${o.bridge}" %*\r\n`
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
  return `#!/bin/sh\n# Choo Choo's MCP bridge launcher. Written by Choo Choo; edits are overwritten.\nELECTRON_RUN_AS_NODE=1 exec ${q(o.runtime)} ${q(o.bridge)} "$@"\n`
}

/** The file other apps' bridge reads the socket and token from. */
export const outsideTokenFile = () => join(dir, 'outside-app.json')

/** Starts the socket if it isn't running. Returns its path. */
export function ensureServer(): Promise<string> {
  if (server) return Promise.resolve(sockPath)
  if (starting) return starting
  if (!dir) return Promise.reject(new Error('Local tool server is not configured'))
  starting = new Promise<string>((resolve, reject) => {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(bridgePath(), LOCAL_BRIDGE_SCRIPT)
    writeFileSync(launcherPath(), launcherScript({ runtime, bridge: bridgePath() }), { mode: 0o755 })
    const path = socketPath(dir)
    if (process.platform !== 'win32' && existsSync(path)) rmSync(path, { force: true })
    const s = createServer(onConnection)
    s.once('error', (e) => {
      starting = null
      reject(e)
    })
    s.listen(path, () => {
      if (process.platform !== 'win32') chmodSync(path, 0o600)
      server = s
      sockPath = path
      starting = null
      resolve(path)
    })
  })
  return starting
}

function onConnection(sock: Socket) {
  sockets.set(sock, '')
  sock.setEncoding('utf8')
  let set: Toolset | undefined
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
    if (!set) {
      // The first line must be a token we handed out; anything else closes the connection.
      const auth = String((msg as { auth?: unknown })?.auth ?? '')
      for (const [tok, s] of sets)
        if (sameSecret(auth, tok)) {
          set = s
          sockets.set(sock, tok)
        }
      if (!set) sock.destroy()
      return
    }
    const s = set
    // One at a time, in order: a call may wait on the person's OK.
    queue = queue.then(async () => {
      const out = await handleToolsetRpc(msg as RpcRequest, s, version).catch((e) => ({
        jsonrpc: '2.0',
        id: (msg as RpcRequest)?.id ?? null,
        error: { code: -32603, message: (e as Error).message }
      }))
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
}

/** Hands out a token for a toolset. Call release when the turn ends. */
export async function register(set: Toolset): Promise<{ token: string; socket: string; bridge: string; launcher: string; release: () => void }> {
  const socket = await ensureServer()
  const token = randomBytes(32).toString('base64url')
  sets.set(token, set)
  return {
    token,
    socket,
    bridge: bridgePath(),
    launcher: launcherPath(),
    release: () => {
      sets.delete(token)
      cutOff(token)
    }
  }
}

let outsideToken = ''
let outsideSet: Toolset | null = null

/** Turns other apps' access on (writing the token file) or off (forgetting the token). */
export async function setOutsideApps(set: Toolset | null, o: { reset?: boolean } = {}) {
  if (outsideToken) {
    sets.delete(outsideToken)
    // Turning it off or resetting closes apps connected now; keeping the token reconnects nobody new.
    if (!set || o.reset) cutOff(outsideToken)
  }
  outsideToken = ''
  outsideSet = null
  if (!set) {
    if (dir) rmSync(outsideTokenFile(), { force: true })
    return
  }
  const socket = await ensureServer()
  let token = ''
  if (!o.reset) {
    try {
      const f = JSON.parse(readFileSync(outsideTokenFile(), 'utf8')) as { token?: string; socket?: string }
      if (typeof f.token === 'string' && f.token.length >= 32) token = f.token
    } catch {
      // No file yet.
    }
  }
  token ||= randomBytes(32).toString('base64url')
  // The socket can move between launches (temp folder, Windows pipe name), so the file always says where it is.
  writeFileSync(outsideTokenFile(), `${JSON.stringify({ socket, token })}\n`, { mode: 0o600 })
  outsideToken = token
  outsideSet = set
  sets.set(token, set)
}

/** The other-apps token, for the HTTP endpoint's config. Empty while other apps are off. */
export const outsideTokenNow = () => outsideToken

// ---------------------------------------------------------------------------------------------
// Optional Streamable HTTP endpoint for other apps that only speak HTTP (docs/prd/gemini-orchestrator.md).
// It listens on 127.0.0.1 only, answers the same token as the socket, and refuses requests whose Host
// isn't loopback (DNS rebinding) or that carry an Origin (a web page). No server-sent events: every
// request gets its JSON answer, which the Streamable HTTP transport allows.
// ---------------------------------------------------------------------------------------------

let http: HttpServer | null = null
let httpPort = 0
let httpLabel = ''

/** Hosts a request may name: this endpoint on loopback, nothing else. */
export function loopbackHost(host: string | undefined, port: number): boolean {
  return !!host && [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(host.toLowerCase())
}

/** Whether an HTTP request may reach the tools: loopback Host, no Origin, the right bearer token. */
export function httpAllowed(h: { host?: string; origin?: string; authorization?: string }, port: number, token: string): 'ok' | 'forbidden' | 'unauthorized' {
  if (!loopbackHost(h.host, port) || h.origin) return 'forbidden'
  const auth = (h.authorization ?? '').trim()
  const given = auth.slice(0, 7).toLowerCase() === 'bearer ' ? auth.slice(7).trim() : ''
  return given && sameSecret(given, token) ? 'ok' : 'unauthorized'
}

async function onHttp(req: IncomingMessage, res: ServerResponse) {
  const send = (code: number, body?: unknown) => {
    res.statusCode = code
    if (body === undefined) return res.end()
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(body))
  }
  const verdict = httpAllowed({ host: req.headers.host, origin: req.headers.origin, authorization: req.headers.authorization }, httpPort, outsideToken)
  if (verdict === 'forbidden') return send(403, { error: 'Forbidden' })
  if (verdict === 'unauthorized' || !outsideSet) return send(401, { error: 'Unauthorized' })
  if ((req.url ?? '').split('?')[0] !== '/mcp') return send(404, { error: 'Not found' })
  if (req.method === 'DELETE') return send(200)
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST')
    return send(405, { error: 'Only POST: this server sends no event stream.' })
  }
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 1024 * 1024) return send(413, { error: 'Too large' })
  }
  let msg: unknown
  try {
    msg = JSON.parse(body)
  } catch {
    return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
  }
  const set = outsideSet
  const labelled: Toolset = { ...set, name: set.name, instructions: [set.instructions, httpLabel ? `This is Choo Choo on ${httpLabel}.` : ''].filter(Boolean).join(' ') }
  const one = (m: unknown) =>
    handleToolsetRpc(m as RpcRequest, labelled, version).catch((e) => ({ jsonrpc: '2.0', id: (m as RpcRequest)?.id ?? null, error: { code: -32603, message: (e as Error).message } }))
  const out = Array.isArray(msg) ? (await Promise.all(msg.map(one))).filter(Boolean) : await one(msg)
  if (!out || (Array.isArray(out) && !out.length)) return send(202)
  send(200, out)
}

/** Starts the HTTP endpoint on 127.0.0.1:port, or stops it with null. */
export async function setHttp(o: { port: number; label: string } | null): Promise<void> {
  if (http && (!o || o.port !== httpPort)) {
    http.close()
    http.closeAllConnections?.()
    http = null
    httpPort = 0
  }
  if (!o) return
  httpLabel = o.label
  if (http) return
  await new Promise<void>((resolve, reject) => {
    const s = createHttpServer((req, res) => void onHttp(req, res))
    s.once('error', reject)
    s.listen(o.port, '127.0.0.1', () => {
      s.off('error', reject)
      http = s
      httpPort = (s.address() as { port: number }).port
      resolve()
    })
  })
}

export const httpPortNow = () => httpPort

export function stop() {
  void setHttp(null)
  for (const s of sockets.keys()) s.destroy()
  sockets.clear()
  sets.clear()
  outsideToken = ''
  server?.close()
  server = null
  sockPath = ''
}
