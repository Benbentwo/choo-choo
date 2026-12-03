/**
 * Remote start: a small MCP server inside Choo Choo with a start_workspace tool, so an MCP client
 * on this computer (Claude Code, Claude desktop, another local agent) can start a workspace from a
 * task and an optional Slack or Notion link. Local only: it answers only requests addressed to
 * 127.0.0.1 or localhost. Off by default. See docs/prd/remote-start.md and decisions 0027 and 0028.
 *
 * This file holds the parts that need no Electron or network: settings, link handling, auth checks
 * and the JSON-RPC handling. src/main/mcpServer.ts runs the HTTP listener around them.
 */
import { isNotionLink, parseSlackLink } from './linkSources'
import type { WorkspaceSource } from './types'

export interface RemoteStart {
  enabled: boolean
  /** Loopback port the server listens on. */
  port: number
  /** Secret that every request must carry, in the URL path or as a bearer token. Made by the app. */
  token: string
  /** Start remote workspaces in plan mode, so the agent proposes a plan and waits. */
  planFirst: boolean
}

/** Whether the listener is up, for Settings. */
export interface RemoteStartStatus {
  listening: boolean
  port?: number
  error?: string
}

export const DEFAULT_REMOTE_START: RemoteStart = { enabled: false, port: 4567, token: '', planFirst: true }

/** Fills gaps and drops bad values. `makeToken` is called only when the server is on and has no token. */
export function normalizeRemoteStart(r: Partial<RemoteStart> | undefined, makeToken: () => string): RemoteStart {
  const port = Number(r?.port)
  const out: RemoteStart = {
    enabled: !!r?.enabled,
    port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_REMOTE_START.port,
    token: typeof r?.token === 'string' && TOKEN.test(r.token) ? r.token : '',
    planFirst: r?.planFirst ?? DEFAULT_REMOTE_START.planFirst
  }
  if (out.enabled && !out.token) out.token = makeToken()
  return out
}

/** Tokens are URL-safe and long enough that guessing one is hopeless (the app makes 43 characters). */
const TOKEN = /^[A-Za-z0-9_-]{32,128}$/

/** The path a client URL uses: the token can ride in the path for clients that can't send headers. */
export const mcpPath = (token: string) => `/mcp/${token}`

/** The URL to give a client on this computer. `base` is the local origin, `http://127.0.0.1:<port>`. */
export function connectorUrl(base: string, token: string): string {
  return `${base.replace(/\/+$/, '')}${mcpPath(token)}`
}

/** Compares in time that doesn't depend on where the strings differ. */
export function sameSecret(a: string, b: string): boolean {
  if (!a || !b) return false
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= a.charCodeAt(i % a.length) ^ b.charCodeAt(i % b.length)
  return diff === 0
}

/**
 * Whether a request may use the server: the token in the path (`/mcp/<token>`) or in
 * `Authorization: Bearer <token>` on `/mcp`. Anything else is refused.
 */
export function authorized(token: string, path: string, authHeader: string | undefined): boolean {
  if (!token) return false
  const clean = path.split('?')[0].replace(/\/+$/, '')
  if (clean.startsWith('/mcp/')) return sameSecret(clean.slice('/mcp/'.length), token)
  if (clean === '/mcp') {
    const m = (authHeader ?? '').match(/^Bearer\s+(\S+)$/i)
    return !!m && sameSecret(m[1], token)
  }
  return false
}

/**
 * Browsers send Origin; local MCP clients don't. A web page could otherwise reach a loopback port,
 * so any request from a page is refused.
 */
export function originAllowed(origin: string | undefined): boolean {
  return !origin?.trim()
}

/**
 * Local only: the request must be addressed to this computer's loopback name. A tunnel or proxy
 * forwarding a public hostname to the port carries that hostname, so it is refused, and so is a
 * DNS-rebinding page that resolves its own name to 127.0.0.1.
 */
export function hostAllowed(host: string | undefined): boolean {
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i.test((host ?? '').trim())
}

/** The workspace source for a link: a Slack thread or a Notion page. Throws on any other link. */
export function sourceForLink(link: string | undefined): WorkspaceSource | undefined {
  const l = link?.trim()
  if (!l) return undefined
  if (parseSlackLink(l)) return { kind: 'slack', url: l }
  if (isNotionLink(l)) return { kind: 'notion', id: l }
  throw new Error('link must be a Slack message link (https://<workspace>.slack.com/archives/...) or a Notion page link.')
}

// ---------------------------------------------------------------------------------------------
// MCP over JSON-RPC. Only what a tools-only server needs: initialize, ping, tools/list, tools/call.
// Responses are plain JSON (Streamable HTTP lets a server answer without SSE).
// ---------------------------------------------------------------------------------------------

export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

export interface RemoteRepo {
  id: string
  name: string
}

export interface RemoteWorkspace {
  id: string
  title: string
  repo: string
  branch: string
  status: string
  lastMessage?: string
}

export interface StartRequest {
  repo?: string
  prompt: string
  link?: string
  title?: string
  planFirst?: boolean
}

/** What the server needs from the app. index.ts supplies it; tests pass fakes. */
export interface RemoteHost {
  repos(): RemoteRepo[]
  start(repoId: string, req: StartRequest & { source?: WorkspaceSource }): Promise<RemoteWorkspace>
  workspace(id: string): RemoteWorkspace | undefined
}

export const TOOLS = [
  {
    name: 'list_repos',
    description: 'List the repositories Choo Choo can start workspaces in, by name.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'start_workspace',
    description:
      'Start a new Choo Choo workspace (a git worktree, a branch and a Claude Code agent) on the person\'s machine and give the agent a task. Returns right away; the agent works in the background. ' +
      'Pass a Slack thread or Notion page link when the task comes from one: the agent reads it with its own Slack or Notion tools.',
    inputSchema: {
      type: 'object',
      properties: {
        repo: { type: 'string', description: 'Repository name from list_repos. Optional when Choo Choo has only one.' },
        prompt: { type: 'string', description: 'Complete instructions for the agent. It cannot see this conversation.' },
        link: { type: 'string', description: 'Optional Slack message link or Notion page link the task comes from.' },
        title: { type: 'string', description: 'Optional short name for the workspace in the sidebar.' },
        plan_first: { type: 'boolean', description: 'Start in plan mode so the agent proposes a plan and waits. Defaults to the person\'s Remote start setting.' }
      },
      required: ['prompt'],
      additionalProperties: false
    }
  },
  {
    name: 'get_workspace',
    description: 'Read a workspace started with start_workspace: its status, branch and the last thing its agent said.',
    inputSchema: { type: 'object', properties: { workspace_id: { type: 'string' } }, required: ['workspace_id'], additionalProperties: false }
  }
] as const

type Json = Record<string, unknown>
export interface RpcRequest {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Json
}

const ok = (id: RpcRequest['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result })
const fail = (id: RpcRequest['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })
const toolText = (value: unknown, isError = false) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }], ...(isError ? { isError: true } : {}) })

function pickRepo(repos: RemoteRepo[], name: unknown): RemoteRepo {
  const names = repos.map((r) => r.name).join(', ')
  if (!repos.length) throw new Error('Choo Choo has no repositories yet. Add one in the app first.')
  if (typeof name !== 'string' || !name.trim()) {
    if (repos.length === 1) return repos[0]
    throw new Error(`Say which repo: one of ${names}.`)
  }
  const n = name.trim()
  const r = repos.find((x) => x.name === n || x.id === n) ?? repos.find((x) => x.name.toLowerCase() === n.toLowerCase())
  if (!r) throw new Error(`No repo ${n}. Use one of ${names}.`)
  return r
}

async function callTool(host: RemoteHost, name: string, args: Json, defaults: { planFirst: boolean }) {
  try {
    if (name === 'list_repos') return toolText(host.repos().map((r) => r.name))
    if (name === 'start_workspace') {
      const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : ''
      if (!prompt) throw new Error('prompt is required.')
      if (prompt.length > 20_000) throw new Error('prompt is too long (20,000 characters at most).')
      const link = typeof args.link === 'string' ? args.link : undefined
      const source = sourceForLink(link)
      const repo = pickRepo(host.repos(), args.repo)
      const title = typeof args.title === 'string' ? args.title.trim().slice(0, 80) : undefined
      const planFirst = typeof args.plan_first === 'boolean' ? args.plan_first : defaults.planFirst
      return toolText(await host.start(repo.id, { repo: repo.name, prompt, link: link?.trim() || undefined, title: title || undefined, planFirst, source }))
    }
    if (name === 'get_workspace') {
      const ws = typeof args.workspace_id === 'string' ? host.workspace(args.workspace_id) : undefined
      if (!ws) throw new Error('No workspace with that id was started remotely.')
      return toolText(ws)
    }
    return null
  } catch (e) {
    return toolText(e instanceof Error ? e.message : String(e), true)
  }
}

/**
 * Answers one JSON-RPC message. Returns null for notifications, which get no response body.
 * `version` is the app's version, reported in serverInfo.
 */
export async function handleRpc(msg: RpcRequest, host: RemoteHost, opts: { version: string; planFirst: boolean }): Promise<Json | null> {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Invalid request')
  const isNotification = msg.id === undefined
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : ''
      return ok(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'choo-choo', title: 'Choo Choo', version: opts.version },
        instructions: 'Starts Choo Choo workspaces (git worktree + Claude Code agent) on the person\'s machine. Call list_repos, then start_workspace with a complete prompt.'
      })
    }
    case 'ping':
      return ok(msg.id, {})
    case 'tools/list':
      return ok(msg.id, { tools: TOOLS })
    case 'tools/call': {
      const name = typeof msg.params?.name === 'string' ? msg.params.name : ''
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}) as Json
      const result = await callTool(host, name, args, { planFirst: opts.planFirst })
      return result ? ok(msg.id, result) : fail(msg.id, -32602, `Unknown tool: ${name}`)
    }
    default:
      if (isNotification) return null
      return fail(msg.id, -32601, `Method not found: ${msg.method}`)
  }
}

/** The prompt the workspace's agent gets: the link's context (when there is one), then the task. */
export function remotePrompt(prompt: string, context: string | undefined): string {
  return [context, prompt.trim()].filter(Boolean).join('\n\n')
}
