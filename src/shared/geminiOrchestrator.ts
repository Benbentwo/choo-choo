/**
 * Project chats and threads on Gemini (experimental, docs/prd/gemini-orchestrator.md). The
 * orchestrator's tools are written for the Agent SDK; here they are captured as plain definitions
 * and served to Gemini CLI over Choo Choo's local tool server (shared/localMcp.ts), with the same
 * permission rules as on Claude.
 */
import { z } from 'zod'
import { errorResult, type LocalTool, type Toolset, type ToolResult } from './localMcp'
import { isClaudeModel, providerOfModel } from './models'
import { memoryHash } from './usageSavings'
import type { ModelId, Settings } from './types'

type Json = Record<string, unknown>

/** Whether a model can run a project chat or thread under these settings. */
export function orchestratorModelOk(model: ModelId, s: Pick<Settings, 'experimentalGeminiOrchestrator'>): boolean {
  return isClaudeModel(model) || (s.experimentalGeminiOrchestrator === true && providerOfModel(model) === 'google')
}

/** The model an orchestrator chat runs on: its own when allowed, otherwise Opus. */
export function orchestratorModel(model: ModelId, s: Pick<Settings, 'experimentalGeminiOrchestrator'>): ModelId {
  return orchestratorModelOk(model, s) ? model : 'opus'
}

/** A tool the SDK's `tool()` made: a zod shape and a handler. */
export interface SdkToolDef {
  name: string
  description: string
  inputSchema: Record<string, z.ZodType>
  handler: (args: never, extra: unknown) => Promise<ToolResult>
}

/** What createSdkMcpServer returns when captured. */
export interface CapturedServer {
  captured: true
  name: string
  instructions?: string
  tools: SdkToolDef[]
}

export const isCaptured = (x: unknown): x is CapturedServer => !!x && typeof x === 'object' && (x as CapturedServer).captured === true

/** The SDK module with createSdkMcpServer swapped for one that hands back its tools. */
export function captureSdk<T extends object>(sdk: T): T {
  return {
    ...sdk,
    createSdkMcpServer: (o: { name: string; instructions?: string; tools?: SdkToolDef[] }): CapturedServer => ({
      captured: true,
      name: o.name,
      instructions: o.instructions,
      tools: o.tools ?? []
    })
  }
}

/** JSON Schema for a tool's zod shape, as MCP clients expect it. */
export function jsonSchemaOf(shape: Record<string, z.ZodType>): Json {
  const schema = z.toJSONSchema(z.object(shape), { unrepresentable: 'any' }) as Json
  delete schema.$schema
  return schema
}

/**
 * A captured server as a toolset for the local tool server. `ask` decides each call the way the
 * Claude path's canUseTool does (it gets the Claude-style tool id, mcp__<server>__<tool>).
 */
export function toolsetFrom(server: CapturedServer, o: { ask: (toolId: string, input: Json) => Promise<boolean>; signal?: AbortSignal }): Toolset {
  const listed: LocalTool[] = server.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: jsonSchemaOf(t.inputSchema) }))
  return {
    name: server.name,
    instructions: server.instructions,
    tools: () => listed,
    call: async (name, args) => {
      const t = server.tools.find((x) => x.name === name)
      if (!t) return null
      const parsed = z.object(t.inputSchema).safeParse(args)
      if (!parsed.success) return errorResult(`Invalid arguments for ${name}: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`)
      if (!(await o.ask(`mcp__${server.name}__${name}`, parsed.data as Json))) return errorResult('The person declined this tool call.')
      return t.handler(parsed.data as never, { signal: o.signal })
    }
  }
}

/** Gemini CLI's own tools that write files or its own memory. Denied for orchestrator chats, which don't edit. */
export const GEMINI_WRITE_TOOLS = ['write_file', 'replace', 'save_memory']

/**
 * The policy file passed with `--policy` for an orchestrator turn: deny rules for the write tools.
 * A deny rule with no argument pattern hides the tool from the model entirely. Policies passed by
 * flag sit in the user tier, above Gemini CLI's defaults.
 */
export function geminiOrchestratorPolicy(): string {
  return GEMINI_WRITE_TOOLS.map((t) => `[[rule]]\ntoolName = "${t}"\ndecision = "deny"\npriority = 999\n`).join('\n')
}

export interface GeminiServer {
  /** Server alias; Gemini names its tools mcp_<alias>_<tool>. No underscores. */
  alias: string
  command: string
  args: string[]
  env: Record<string, string>
  timeoutMs: number
}

/**
 * The workspace settings (.gemini/settings.json) in the folder an orchestrator turn runs in, a
 * folder Choo Choo owns, never the repo. Gemini CLI merges it over the person's own settings, so
 * their sign-in and servers stay. Gemini CLI only reads a system settings file that root owns, so
 * that isn't an option.
 */
export function geminiOrchestratorSettings(servers: GeminiServer[]): Json {
  const mcpServers: Json = {}
  for (const s of servers) mcpServers[s.alias] = { command: s.command, args: s.args, env: s.env, timeout: s.timeoutMs, trust: true, description: 'Choo Choo' }
  return { mcpServers }
}

/** Alias for a server on Gemini: no underscores (see GeminiServer.alias). */
export const geminiAlias = (name: string) => name.replace(/_/g, '-')

/**
 * The text Gemini gets for an orchestrator turn. Gemini has no system prompt to append to, so the
 * orchestrator's instructions ride with the first turn of a session, and again only when they change.
 */
export function orchestratorTurn(o: { instructions: string; repoDirs?: string[]; lastHash?: string; newSession: boolean; memoryPrefix?: string; prompt: string; autoShell?: boolean }): {
  text: string
  hash: string
} {
  const dirs = o.repoDirs ?? []
  const hash = memoryHash(`${o.instructions}\n${dirs.join('\n')}${o.autoShell ? '\nauto' : ''}`)
  const send = o.newSession || o.lastHash !== hash
  const head = send
    ? [
        '<choo-choo-instructions>',
        'You are running inside Choo Choo as the orchestrator described below. These instructions replace any earlier copy and are not part of the message.',
        'Your Choo Choo tools come from the MCP server "choo" (Gemini names them mcp_choo_<tool>, for example mcp_choo_start_workspace); the instructions call them by the short name.',
        'You cannot write or edit files here: code changes happen in workspaces you start.',
        ...(dirs.length
          ? [`Your shell starts in a scratch folder, not a repo. The repos are readable at: ${dirs.join(', ')}. Run git and gh there (git -C <path>, or cd <path> && gh ...).`]
          : []),
        o.autoShell
          ? "Your shell runs the commands Antigravity's auto mode judges safe. Use it to read and check things, never to change files, branches or commits: changes happen in workspaces you start, and Choo Choo's one-writer lock doesn't see this chat, so a change here can collide with a workspace's."
          : 'Your shell runs only single read-only commands: git status, log, diff, show, rev-parse, rev-list, ls-remote or submodule status (as git -C <path> <command>), and gh pr or gh issue view, list, diff or checks. Choo Choo refuses scripts, loops, command substitution and any other command, so run one command at a time.',
        'To see whether the repos are up to date (branch, ahead/behind the remote, uncommitted changes, submodules), call repo_status instead of git.',
        '',
        o.instructions.trim(),
        '</choo-choo-instructions>'
      ].join('\n')
    : ''
  return { text: [head, o.memoryPrefix ?? '', o.prompt].filter(Boolean).join('\n\n'), hash }
}
