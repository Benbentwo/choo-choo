/**
 * Choo Choo's local tool server (docs/prd/gemini-orchestrator.md): Choo Choo's tools over MCP on a
 * socket only this user can open, for agents that aren't Claude Code (a Gemini CLI orchestrator)
 * and for other apps on this computer (Settings › Integrations › Other apps). It never listens on a
 * network port. Each connection sends a token first, and the token decides which tools it gets.
 *
 * This file is the pure part: the bridge script, the tools-only MCP handler and the config other
 * apps paste. main/localMcp.ts runs the socket.
 */
import { PROTOCOL_VERSIONS, type RpcRequest } from './duet'

type Json = Record<string, unknown>

/** A tool as an MCP client sees it. */
export interface LocalTool {
  name: string
  description: string
  inputSchema: Json
}

export interface ToolResult {
  content: { type: string; text?: string }[]
  isError?: boolean
  structuredContent?: Record<string, unknown>
}

/** What one token reaches: its tools, and how to call one. */
export interface Toolset {
  name: string
  instructions?: string
  tools: () => LocalTool[]
  call: (name: string, args: Json) => Promise<ToolResult | null>
}

const ok = (id: RpcRequest['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result })
const fail = (id: RpcRequest['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } })

export const errorResult = (message: string): ToolResult => ({ content: [{ type: 'text', text: message }], isError: true })

/** Answers one JSON-RPC message for a toolset. Returns null for notifications, which get no reply. */
/**
 * Gemini CLI copies a text result that parses as JSON into structuredContent, then rejects it unless it
 * is an object, so a tool that answers "[]" looks like an error. Give such results an object form first.
 */
export function withStructured(result: ToolResult): ToolResult {
  const first = result.content?.[0]
  if (result.structuredContent || result.isError || first?.type !== 'text' || typeof first.text !== 'string') return result
  try {
    const parsed: unknown = JSON.parse(first.text)
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) return result
    return { ...result, structuredContent: { result: parsed } }
  } catch {
    return result
  }
}

export async function handleToolsetRpc(msg: RpcRequest, set: Toolset, version: string): Promise<Json | null> {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Invalid request')
  const isNotification = msg.id === undefined
  switch (msg.method) {
    case 'initialize': {
      const asked = typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : ''
      return ok(msg.id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: set.name, title: 'Choo Choo', version },
        ...(set.instructions ? { instructions: set.instructions } : {})
      })
    }
    case 'ping':
      return ok(msg.id, {})
    case 'tools/list':
      return ok(msg.id, { tools: set.tools() })
    case 'tools/call': {
      const name = typeof msg.params?.name === 'string' ? msg.params.name : ''
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}) as Json
      try {
        const result = await set.call(name, args)
        return result ? ok(msg.id, withStructured(result)) : fail(msg.id, -32602, `Unknown tool: ${name}`)
      } catch (e) {
        return ok(msg.id, errorResult(e instanceof Error ? e.message : String(e)))
      }
    }
    default:
      if (isNotification) return null
      return fail(msg.id, -32601, `Method not found: ${msg.method}`)
  }
}

/**
 * The stdio bridge an MCP client starts: connects to Choo Choo's socket, sends the token, then
 * passes MCP messages through both ways. The token comes from CHOO_MCP_TOKEN, or from the file
 * CHOO_MCP_TOKEN_FILE names (so another app's config never holds it). Plain Node, no dependencies.
 */
export const LOCAL_BRIDGE_SCRIPT = `'use strict'
// Choo Choo's MCP bridge. Written by Choo Choo; edits are overwritten.
const net = require('net')
const fs = require('fs')
let socket = process.env.CHOO_MCP_SOCKET || ''
let token = process.env.CHOO_MCP_TOKEN || ''
try {
  if (process.env.CHOO_MCP_TOKEN_FILE) {
    const f = JSON.parse(fs.readFileSync(process.env.CHOO_MCP_TOKEN_FILE, 'utf8'))
    socket = socket || f.socket || ''
    token = token || f.token || ''
  }
} catch (e) {
  process.stderr.write('Choo Choo is not set up for other apps: ' + e.message + '\\n')
  process.exit(1)
}
const sock = net.connect(socket)
sock.setEncoding('utf8')
sock.on('connect', () => {
  sock.write(JSON.stringify({ auth: token }) + '\\n')
  process.stdin.pipe(sock)
  sock.pipe(process.stdout)
})
sock.on('error', (e) => {
  process.stderr.write('Choo Choo is not reachable (is it open?): ' + e.message + '\\n')
  process.exit(1)
})
sock.on('close', () => process.exit(0))
process.stdin.on('end', () => sock.end())
`

/** Server name other apps see. No underscore: Gemini-based clients split tool names on the first one. */
export const OUTSIDE_SERVER = 'choo-choo'

/**
 * The `mcpServers` entry another app (Antigravity, Gemini CLI, Claude Code, Cursor...) pastes into
 * its MCP config. The token stays in Choo Choo's own file.
 */
export function outsideAppConfig(o: { launcher: string; tokenFile: string }) {
  return {
    mcpServers: {
      [OUTSIDE_SERVER]: {
        command: o.launcher,
        args: [] as string[],
        env: { CHOO_MCP_TOKEN_FILE: o.tokenFile }
      }
    }
  }
}

/** The entry for an app that connects over HTTP. `serverUrl` is Antigravity's key; Gemini CLI calls it `httpUrl`, others `url`. */
export function outsideHttpConfig(o: { port: number; token: string }) {
  const url = `http://127.0.0.1:${o.port}/mcp`
  return { mcpServers: { [OUTSIDE_SERVER]: { serverUrl: url, headers: { Authorization: `Bearer ${o.token}` } } } }
}
