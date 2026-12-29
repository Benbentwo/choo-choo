/**
 * Claude Duet integration: Settings › Integrations › Claude Duet runs a long-lived Claude Code
 * "dispatcher" session with Remote Control on, so Claude Duet (or claude.ai/code, or the Claude
 * app) can hand work to Choo Choo's projects, threads and workspaces. See docs/prd/claude-duet.md
 * and decision 0028.
 *
 * Nothing listens on the network. Remote Control connects out to Anthropic under the person's own
 * Claude sign-in. The dispatcher reaches Choo Choo through a small stdio MCP bridge that talks to a
 * local socket (a named pipe on Windows) that only this user can open.
 *
 * This file holds the parts that need no Electron: settings, the dispatcher's files and the MCP
 * JSON-RPC handling. src/main/duet.ts runs the socket and the dispatcher process around them.
 */

import type { Effort, ModelId } from './types'

export interface DuetSettings {
  enabled: boolean
  /** all: every repo. picked: only repoIds, plus every repo whose GitHub owner is in owners. */
  scope: 'all' | 'picked'
  /** Repos the dispatcher may touch when scope is picked, by repo id. */
  repoIds: string[]
  /** GitHub owners (orgs or users) whose repos it may touch when scope is picked, including ones added later. */
  owners: string[]
  /** New workspaces start in plan mode, so their agent proposes a plan and waits. */
  planFirst: boolean
  /** Ask in Choo Choo before the dispatcher starts or messages anything. */
  askFirst: boolean
  /**
   * Start the dispatcher in Claude Code's auto permission mode, so the Claude app's "Always allow
   * messages" switch works (it only does while the session is in auto mode). Off: dontAsk.
   */
  autoMode: boolean
  /** The dispatcher's model. It only forwards requests, so a light one is plenty. */
  model: DuetModel
  /** Its thinking level. */
  effort: Effort
  /**
   * Experimental: other apps on this computer (an MCP client such as Antigravity) get the same tools,
   * repo list, plan-first and ask-first rules, through Choo Choo's local tool server (shared/localMcp.ts).
   */
  outsideApps: boolean
  /** With outsideApps: also answer MCP over Streamable HTTP on 127.0.0.1, for apps that only speak HTTP. */
  outsideHttp: boolean
  /** Port for that endpoint. */
  outsideHttpPort: number
  /** A name for this computer, shown to apps that connect (later: to paired computers). Empty: the computer's name. */
  machineLabel: string
}

/** Models the dispatcher can run on. Codex can't run Claude Code's Remote Control. */
export const DUET_MODELS = ['haiku', 'sonnet', 'opus', 'fable'] as const satisfies readonly ModelId[]
export type DuetModel = (typeof DUET_MODELS)[number]
const DUET_EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

export const DEFAULT_DUET: DuetSettings = {
  enabled: false,
  scope: 'all',
  repoIds: [],
  owners: [],
  planFirst: true,
  askFirst: false,
  autoMode: true,
  model: 'sonnet',
  effort: 'low',
  outsideApps: false,
  outsideHttp: false,
  outsideHttpPort: 47790,
  machineLabel: ''
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && !!x))] : [])

export function normalizeDuet(d: Partial<DuetSettings> | undefined): DuetSettings {
  return {
    enabled: !!d?.enabled,
    scope: d?.scope === 'picked' ? 'picked' : 'all',
    repoIds: strings(d?.repoIds),
    owners: strings(d?.owners),
    planFirst: d?.planFirst ?? DEFAULT_DUET.planFirst,
    askFirst: !!d?.askFirst,
    autoMode: d?.autoMode ?? DEFAULT_DUET.autoMode,
    model: DUET_MODELS.includes(d?.model as DuetModel) ? (d!.model as DuetModel) : DEFAULT_DUET.model,
    effort: DUET_EFFORTS.includes(d?.effort as Effort) ? (d!.effort as Effort) : DEFAULT_DUET.effort,
    outsideApps: !!d?.outsideApps,
    outsideHttp: !!d?.outsideHttp,
    outsideHttpPort: Number.isInteger(d?.outsideHttpPort) && d!.outsideHttpPort! >= 1024 && d!.outsideHttpPort! <= 65535 ? d!.outsideHttpPort! : DEFAULT_DUET.outsideHttpPort,
    machineLabel: typeof d?.machineLabel === 'string' ? d.machineLabel.trim().slice(0, 60) : ''
  }
}

/** What the dispatcher is launched with; a change restarts it (main/duet.ts). */
export type DispatcherLaunch = Pick<DuetSettings, 'autoMode' | 'model' | 'effort'>
export const launchKey = (d: DispatcherLaunch) => `${d.autoMode ? 'auto' : 'dontAsk'}|${d.model}|${d.effort}`

/** The name the dispatcher's session has in claude.ai/code, and the one to tell Duet. */
export const DISPATCHER_NAME = 'Choo Choo dispatcher'

/** What Settings shows about the dispatcher. */
export interface DuetStatus {
  state: 'off' | 'starting' | 'connected' | 'waiting' | 'stopped'
  /** The session link once Claude Code prints it. */
  url?: string
  /** Why it stopped, or what it's waiting on. */
  error?: string
  /** Terminal id of the dispatcher's process, for showing it in Settings. */
  terminalId: string
  /** Times it was restarted since it was turned on. */
  restarts: number
}

export const DUET_TERMINAL_ID = 'duet:dispatcher'

/** Whether a repo is inside the allowlist: every repo, or one picked by itself or by its GitHub owner. */
export function repoAllowed(s: Pick<DuetSettings, 'scope' | 'repoIds' | 'owners'>, repo: { id: string; githubOwner?: string } | undefined): boolean {
  if (!repo) return false
  if (s.scope !== 'picked') return true
  return s.repoIds.includes(repo.id) || (!!repo.githubOwner && s.owners.some((o) => o.toLowerCase() === repo.githubOwner!.toLowerCase()))
}

/** Text put in front of everything the dispatcher sends, so chats and threads know where it came from. */
export const DUET_PREFIX = '[From Claude Duet]'
export const fromDuet = (text: string) => `${DUET_PREFIX} ${text.trim()}`

/** Who is calling the tools: the dispatcher, or another app on this computer. */
export interface Caller {
  /** For approval prompts: "<name> wants to...". */
  name: string
  prefix: string
}
export const DUET_CALLER: Caller = { name: 'Claude Duet', prefix: DUET_PREFIX }
export const OUTSIDE_CALLER: Caller = { name: 'An app on this computer', prefix: '[From another app]' }
const from = (c: Caller, text: string) => `${c.prefix} ${text.trim()}`

// ---------------------------------------------------------------------------------------------
// The dispatcher's working folder: its instructions, the MCP bridge and its permissions.
// ---------------------------------------------------------------------------------------------

/** Every tool name, as Claude Code sees it from the `choo-choo` server in .mcp.json. */
export const toolId = (name: string) => `mcp__choo-choo__${name}`

/** CLAUDE.md for the dispatcher: what it is and how to hand work off. */
export function dispatcherInstructions(): string {
  return `# Choo Choo dispatcher

You are the dispatcher for Choo Choo, a desktop app on this computer that runs coding agents in
git worktrees ("workspaces") and groups them into projects with threads. Claude Duet, claude.ai or
the Claude app send you requests through Remote Control. Your job is to hand each request to the
right place in Choo Choo and report back. You never write code yourself.

How to work:
- Start with \`overview\` to see projects, their threads, repos and active workspaces.
- Work that belongs to an existing project: \`send_to_project\` (its project chat routes it to the
  right thread, or starts one). To continue a specific thread, \`send_to_thread\`.
- A one-off task in a single repo with no project: \`start_workspace\` with complete instructions.
  The agent there can't see this conversation, so say everything it needs.
- Follow up on a workspace with \`message_workspace\`. Check progress with \`read\` (any id from
  \`overview\`).
- Reply with what you started or sent, where (project, thread or workspace name) and its id, so
  the person can ask you about it later.
- If a request is unclear, or names a repo or project you can't find, ask instead of guessing.
- Only use the choo-choo tools. You have no shell or file access here, on purpose.
`
}

/** .mcp.json: the stdio bridge to Choo Choo's local socket. `node` runs the bridge script. */
export function mcpConfig(o: { node: string; nodeEnv: Record<string, string>; bridge: string; socket: string; token: string }) {
  return {
    mcpServers: {
      'choo-choo': {
        command: o.node,
        args: [o.bridge],
        env: { ...o.nodeEnv, CHOO_DUET_SOCKET: o.socket, CHOO_DUET_TOKEN: o.token }
      }
    }
  }
}

/**
 * The settings file passed with `--settings`: the choo-choo server is approved, its tools need no
 * OK, and everything that could touch this computer (shell, file reads and edits, web, subagents)
 * is denied. Deny rules hold in every mode. In auto mode Claude Code's classifier decides on
 * anything not listed; in dontAsk mode it is refused. It goes in by flag, not as the folder's
 * .claude/settings.json, because Claude Code ignores a folder's MCP approvals and allow rules until
 * the folder is trusted, and it sits outside the folder sessions work in.
 *
 * `model` and `effortLevel` pick the dispatcher's model; `effortLevel` doesn't take `max`, which
 * comes from the environment instead (dispatcherEnv).
 */
export function dispatcherSettings(d: DispatcherLaunch = DEFAULT_DUET) {
  return {
    model: d.model,
    ...(d.effort !== 'max' ? { effortLevel: d.effort } : {}),
    enabledMcpjsonServers: ['choo-choo'],
    permissions: {
      defaultMode: d.autoMode ? 'auto' : 'dontAsk',
      allow: TOOLS.map((t) => toolId(t.name)),
      deny: ['Bash', 'PowerShell', 'Edit', 'Write', 'NotebookEdit', 'Read', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Agent']
    }
  }
}

/** The `claude` arguments that start the dispatcher. */
export const dispatcherArgs = (settingsFile: string, d: DispatcherLaunch = DEFAULT_DUET) => [
  'remote-control',
  '--name',
  DISPATCHER_NAME,
  '--spawn',
  'same-dir',
  '--permission-mode',
  d.autoMode ? 'auto' : 'dontAsk',
  '--settings',
  settingsFile
]

/**
 * Environment for the dispatcher. The model and effort variables outrank a model or level the
 * person saved in their own Claude Code settings, and only reach this process and its sessions.
 */
export const dispatcherEnv = (d: DispatcherLaunch = DEFAULT_DUET): Record<string, string> => ({ ANTHROPIC_MODEL: d.model, CLAUDE_CODE_EFFORT_LEVEL: d.effort })

/**
 * The bridge Claude Code starts for the `choo-choo` MCP server: it connects to Choo Choo's socket,
 * sends the token, then passes MCP messages through both ways. Plain Node, no dependencies.
 */
export const BRIDGE_SCRIPT = `'use strict'
// Choo Choo's MCP bridge for the Claude Duet dispatcher. Written by Choo Choo; edits are overwritten.
const net = require('net')
const sock = net.connect(process.env.CHOO_DUET_SOCKET || '')
sock.setEncoding('utf8')
sock.on('connect', () => {
  sock.write(JSON.stringify({ auth: process.env.CHOO_DUET_TOKEN || '' }) + '\\n')
  process.stdin.pipe(sock)
  sock.pipe(process.stdout)
})
sock.on('error', (e) => {
  process.stderr.write('Choo Choo is not reachable: ' + e.message + '\\n')
  process.exit(1)
})
sock.on('close', () => process.exit(0))
process.stdin.on('end', () => sock.end())
`

// ---------------------------------------------------------------------------------------------
// MCP over JSON-RPC, one message per line. Only what a tools-only server needs.
// ---------------------------------------------------------------------------------------------

export const PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

export interface DuetThread {
  id: string
  title: string
  status: string
  resolved?: boolean
  lastMessage?: string
}

export interface DuetWorkspace {
  id: string
  title: string
  repo: string
  branch: string
  status: string
  /** The project and thread that own it, if any. */
  project?: string
  thread?: string
  pr?: number
  lastMessage?: string
}

export interface DuetProject {
  id: string
  name: string
  repos: string[]
  threads: DuetThread[]
}

export interface DuetOverview {
  projects: DuetProject[]
  /** Repos in the allowlist, by name, for start_workspace. */
  repos: { id: string; name: string }[]
  workspaces: DuetWorkspace[]
}

/** What an action the dispatcher wants looks like on the approval prompt. */
export interface DuetAction {
  title: string
  detail: string
}

/** What the server needs from the app. main/duet.ts supplies it; tests pass fakes. */
export interface DuetHost {
  settings(): DuetSettings
  /** Projects, repos and workspaces inside the allowlist. */
  overview(): DuetOverview
  /** Ask the person in Choo Choo. Resolves false when they deny or don't answer. */
  approve(action: DuetAction): Promise<boolean>
  sendToProject(projectId: string, text: string): Promise<string>
  sendToThread(threadId: string, text: string): Promise<string>
  startWorkspace(repoId: string, req: { task: string; title?: string; planFirst: boolean }): Promise<DuetWorkspace>
  messageWorkspace(workspaceId: string, text: string): Promise<string>
  /** Status and recent messages of a project chat, thread or workspace in the allowlist. */
  read(id: string, last: number): string | undefined
}

const str = { type: 'string' } as const

export const TOOLS = [
  {
    name: 'overview',
    description: "List Choo Choo's projects (each with its repos and threads), the repos you may start workspaces in, and active workspaces with their status and the last thing each agent said.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'send_to_project',
    description:
      "Send a request to a project's chat, which hands it to the right thread or starts a new one. Use this for work that belongs to a project. Returns right away; the project works in the background.",
    inputSchema: {
      type: 'object',
      properties: { project: { ...str, description: 'Project name or id from overview.' }, message: { ...str, description: 'The request, in full. Say what done looks like.' } },
      required: ['project', 'message'],
      additionalProperties: false
    }
  },
  {
    name: 'send_to_thread',
    description: 'Send a message to a project thread (by id from overview). Reopens it if resolved. Returns right away.',
    inputSchema: { type: 'object', properties: { thread_id: str, message: str }, required: ['thread_id', 'message'], additionalProperties: false }
  },
  {
    name: 'start_workspace',
    description:
      "Start a new workspace (git worktree, branch and Claude Code agent) in a repo and give its agent a task. The agent can't see this conversation, so the task must be complete. Returns right away.",
    inputSchema: {
      type: 'object',
      properties: {
        repo: { ...str, description: 'Repo name from overview. Optional when there is only one.' },
        task: { ...str, description: 'Complete instructions for the agent.' },
        title: { ...str, description: 'Optional short name for the sidebar.' },
        plan_first: { type: 'boolean', description: "Start in plan mode: the agent proposes a plan and waits. Defaults to the person's setting." }
      },
      required: ['task'],
      additionalProperties: false
    }
  },
  {
    name: 'message_workspace',
    description: "Send a follow-up to a workspace's agent (id from overview or start_workspace).",
    inputSchema: { type: 'object', properties: { workspace_id: str, message: str }, required: ['workspace_id', 'message'], additionalProperties: false }
  },
  {
    name: 'read',
    description: 'Read the status and recent messages of a project chat (project id), thread or workspace.',
    inputSchema: {
      type: 'object',
      properties: { id: str, last: { type: 'integer', minimum: 1, maximum: 50, description: 'How many recent messages, default 10.' } },
      required: ['id'],
      additionalProperties: false
    }
  }
] as const

/** Tools that change something; askFirst puts each through an approval prompt. */
export const WRITE_TOOLS = new Set(['send_to_project', 'send_to_thread', 'start_workspace', 'message_workspace'])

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

const MAX_TEXT = 20_000
function text(args: Json, key: string): string {
  const v = typeof args[key] === 'string' ? (args[key] as string).trim() : ''
  if (!v) throw new Error(`${key} is required.`)
  if (v.length > MAX_TEXT) throw new Error(`${key} is too long (${MAX_TEXT.toLocaleString('en-US')} characters at most).`)
  return v
}

function byName<T extends { id: string; name: string }>(list: T[], name: unknown, what: string): T {
  const names = list.map((x) => x.name).join(', ') || 'none'
  if (typeof name !== 'string' || !name.trim()) {
    if (list.length === 1) return list[0]
    throw new Error(`Say which ${what}: one of ${names}.`)
  }
  const n = name.trim()
  const hit = list.find((x) => x.id === n || x.name === n) ?? list.find((x) => x.name.toLowerCase() === n.toLowerCase())
  if (!hit) throw new Error(`No ${what} "${n}" that you may use. Use one of ${names}.`)
  return hit
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)

/** What the approval prompt says for a tool call. Called after arguments are checked. */
export function describeAction(name: string, args: Json, ov: DuetOverview, who = DUET_CALLER.name): DuetAction {
  const msg = clip(String(args.message ?? args.task ?? ''), 1200)
  if (name === 'send_to_project') return { title: `${who} wants to send a request to ${byName(ov.projects, args.project, 'project').name}`, detail: msg }
  if (name === 'send_to_thread') {
    const t = ov.projects.flatMap((p) => p.threads).find((x) => x.id === args.thread_id)
    return { title: `${who} wants to message the thread "${t?.title ?? args.thread_id}"`, detail: msg }
  }
  if (name === 'start_workspace') return { title: `${who} wants to start a workspace in ${byName(ov.repos, args.repo, 'repo').name}`, detail: msg }
  const w = ov.workspaces.find((x) => x.id === args.workspace_id)
  return { title: `${who} wants to message the workspace "${w?.title ?? args.workspace_id}"`, detail: msg }
}

/** Runs one of TOOLS. Returns null for a name it doesn't know. */
export async function callTool(host: DuetHost, name: string, args: Json, caller: Caller = DUET_CALLER) {
  try {
    const ov = host.overview()
    if (name === 'overview') return toolText(ov)
    if (name === 'read') {
      const id = typeof args.id === 'string' ? args.id.trim() : ''
      const last = typeof args.last === 'number' && Number.isInteger(args.last) ? Math.min(50, Math.max(1, args.last)) : 10
      const out = id ? host.read(id, last) : undefined
      if (!out) throw new Error(`No project, thread or workspace "${id}" that you may read. Call overview for ids.`)
      return toolText(out)
    }
    if (!WRITE_TOOLS.has(name)) return null
    // Check everything before asking the person, so a prompt never shows for a call that would fail.
    let run: () => Promise<unknown>
    if (name === 'send_to_project') {
      const p = byName(ov.projects, args.project, 'project')
      const message = text(args, 'message')
      run = () => host.sendToProject(p.id, from(caller, message))
    } else if (name === 'send_to_thread') {
      const id = typeof args.thread_id === 'string' ? args.thread_id : ''
      if (!ov.projects.some((p) => p.threads.some((t) => t.id === id))) throw new Error(`No thread "${id}" that you may use. Call overview for ids.`)
      const message = text(args, 'message')
      run = () => host.sendToThread(id, from(caller, message))
    } else if (name === 'start_workspace') {
      const repo = byName(ov.repos, args.repo, 'repo')
      const task = text(args, 'task')
      const title = typeof args.title === 'string' ? args.title.trim().slice(0, 80) || undefined : undefined
      const planFirst = typeof args.plan_first === 'boolean' ? args.plan_first : host.settings().planFirst
      run = () => host.startWorkspace(repo.id, { task: from(caller, task), title, planFirst })
    } else {
      const id = typeof args.workspace_id === 'string' ? args.workspace_id : ''
      if (!ov.workspaces.some((w) => w.id === id)) throw new Error(`No workspace "${id}" that you may use. Call overview for ids.`)
      const message = text(args, 'message')
      run = () => host.messageWorkspace(id, from(caller, message))
    }
    if (host.settings().askFirst && !(await host.approve(describeAction(name, args, ov, caller.name)))) throw new Error('The person declined this in Choo Choo. Tell them, and ask what to do instead.')
    return toolText(await run())
  } catch (e) {
    return toolText(e instanceof Error ? e.message : String(e), true)
  }
}

/** Answers one JSON-RPC message. Returns null for notifications, which get no reply. */
export async function handleRpc(msg: RpcRequest, host: DuetHost, version: string): Promise<Json | null> {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Invalid request')
  const isNotification = msg.id === undefined
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : ''
      return ok(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'choo-choo', title: 'Choo Choo', version },
        instructions: "Hands work to Choo Choo's projects, threads and workspaces on this computer. Call overview first."
      })
    }
    case 'ping':
      return ok(msg.id, {})
    case 'tools/list':
      return ok(msg.id, { tools: TOOLS })
    case 'tools/call': {
      const name = typeof msg.params?.name === 'string' ? msg.params.name : ''
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}) as Json
      const result = await callTool(host, name, args)
      return result ? ok(msg.id, result) : fail(msg.id, -32602, `Unknown tool: ${name}`)
    }
    default:
      if (isNotification) return null
      return fail(msg.id, -32601, `Method not found: ${msg.method}`)
  }
}

/** Splits a stream into lines: feed chunks, get whole lines back, keep the rest for next time. */
export function lineReader(onLine: (line: string) => void, max = 1024 * 1024) {
  let buf = ''
  return (chunk: string) => {
    buf += chunk
    if (buf.length > max && !buf.includes('\n')) throw new Error('Message too large')
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '')
      buf = buf.slice(i + 1)
      if (line.trim()) onLine(line)
    }
  }
}

/** Compares in time that doesn't depend on where the strings differ. */
export function sameSecret(a: string, b: string): boolean {
  if (!a || !b) return false
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= a.charCodeAt(i % a.length) ^ b.charCodeAt(i % b.length)
  return diff === 0
}

/**
 * When to start the dispatcher again after it exits: quick at first, slower if it keeps failing.
 * `ranMs` is how long the last run lasted; a long run resets the count. Null: stop trying.
 */
export function restartDelay(failures: number, ranMs: number): { delay: number; failures: number } | null {
  const n = ranMs > 120_000 ? 0 : failures + 1
  if (n > 5) return null
  return { delay: Math.min(5 * 60_000, 3000 * 2 ** n), failures: n }
}

/**
 * The last line Claude Code printed before it stopped, for the status line, so the person sees why
 * without opening the terminal. Skips our own echoed command and blank lines.
 */
export function lastWords(output: string): string {
  const lines = output
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('$ claude'))
  const last = lines.at(-1) ?? ''
  return last.length > 240 ? `${last.slice(0, 240)}…` : last
}

/** Whether Claude Code stopped because it has no sign-in (Remote Control needs the claude.ai one). */
export const signedOut = (output: string): boolean => /not (logged|signed) in|please (log|sign) in|auth login|\/login\b|not authenticated|invalid api key|oauth token (has )?expired/i.test(output)
