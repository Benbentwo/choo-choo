/**
 * Remote start's HTTP listener: MCP over Streamable HTTP on 127.0.0.1, answering with plain JSON.
 * Everything it decides (auth, origins, JSON-RPC) lives in shared/remoteStart.ts so tests cover it
 * without Electron. Off unless Settings > Remote start is on. See docs/prd/remote-start.md.
 *
 * It only listens on loopback and only answers requests addressed to 127.0.0.1 or localhost, so a
 * tunnel or proxy in front of it doesn't make it reachable from elsewhere (decision 0028).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { authorized, handleRpc, hostAllowed, originAllowed, type RemoteHost, type RemoteStart, type RemoteStartStatus as ServerStatus, type RpcRequest } from '@shared/remoteStart'

/** Bodies bigger than this are refused: a start request is a prompt and a link. */
const MAX_BODY = 256 * 1024

let server: Server | null = null
let status: ServerStatus = { listening: false }
let current: { key: string } | null = null

export const serverStatus = (): ServerStatus => status

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0
    const parts: Buffer[] = []
    req.on('data', (c: Buffer) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(new Error('Request body too large'))
        req.destroy()
        return
      }
      parts.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')))
    req.on('error', reject)
  })
}

function json(res: ServerResponse, code: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers })
  res.end(JSON.stringify(body))
}

/** The request handler, exported so tests can drive it on an ephemeral port. */
export function makeHandler(settings: () => RemoteStart, host: RemoteHost, version: string) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const cfg = settings()
    const path = req.url ?? '/'
    // Nothing is said about whether a path exists until the request carries the token.
    if (!cfg.enabled || !authorized(cfg.token, path, req.headers.authorization)) return json(res, 404, { error: 'Not found' })
    if (!hostAllowed(req.headers.host)) return json(res, 403, { error: 'Remote start only answers clients on this computer' })
    if (!originAllowed(req.headers.origin)) return json(res, 403, { error: 'Origin not allowed' })
    if (req.method === 'GET') {
      // No server-to-client stream: everything is answered in the POST's response.
      res.writeHead(405, { Allow: 'POST' })
      return res.end()
    }
    if (req.method === 'DELETE') {
      // Sessions aren't kept, so there is nothing to end.
      res.writeHead(204)
      return res.end()
    }
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' })
      return res.end()
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(await readBody(req))
    } catch (e) {
      return json(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: (e as Error).message.includes('too large') ? 'Request body too large' : 'Parse error' } })
    }
    const opts = { version, planFirst: cfg.planFirst }
    if (Array.isArray(parsed)) {
      const out = (await Promise.all(parsed.map((m) => handleRpc(m as RpcRequest, host, opts)))).filter(Boolean)
      if (!out.length) {
        res.writeHead(202)
        return res.end()
      }
      return json(res, 200, out)
    }
    const reply = await handleRpc(parsed as RpcRequest, host, opts)
    if (!reply) {
      res.writeHead(202)
      return res.end()
    }
    return json(res, 200, reply)
  }
}

/**
 * Starts, restarts or stops the listener to match the settings. Safe to call on every settings save:
 * it only rebinds when on/off or the port changed (the token is read per request).
 */
export function applyRemoteStart(settings: () => RemoteStart, host: RemoteHost, version: string, onChange?: () => void): void {
  const cfg = settings()
  const key = cfg.enabled ? `on:${cfg.port}` : 'off'
  if (current?.key === key && (server || !cfg.enabled)) return
  current = { key }
  const old = server
  server = null
  const bind = () => {
    if (!cfg.enabled) {
      status = { listening: false }
      onChange?.()
      return
    }
    const s = createServer((req, res) => {
      makeHandler(settings, host, version)(req, res).catch((e) => {
        if (!res.headersSent) json(res, 500, { error: (e as Error).message })
        else res.end()
      })
    })
    s.on('error', (e: NodeJS.ErrnoException) => {
      status = { listening: false, port: cfg.port, error: e.code === 'EADDRINUSE' ? `Port ${cfg.port} is already in use. Pick another.` : e.message }
      if (server === s) server = null
      current = null
      onChange?.()
    })
    s.listen(cfg.port, '127.0.0.1', () => {
      status = { listening: true, port: cfg.port }
      onChange?.()
    })
    server = s
  }
  if (old) {
    old.close(() => bind())
    old.closeAllConnections()
  } else bind()
}

export function stopRemoteStart(): void {
  server?.close()
  server?.closeAllConnections()
  server = null
  current = null
  status = { listening: false }
}
