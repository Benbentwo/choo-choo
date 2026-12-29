import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { BackgroundTask, Chat, ChatItem, PermissionDecision, PermissionRequest, Workspace } from '@shared/types'
import * as store from './store'
import * as git from './git'
import { claudeSdkExecutable, installedClaudeRead } from './claudeBinary'
import { providerAuthHint, runCliProvider } from './provider'
import { isClaudeModel, modelName, providerOfModel } from '@shared/models'
import { BUILTIN_ADVISOR_TOOL, builtinAdvisorResult, enabledSubagents, expandShortcuts, renderTurn, runAdvisor, steerMessage, systemAppend } from './extras'
import * as orchestrator from './orchestrator'
import * as localMcp from './localMcp'
import { captureSdk, geminiAlias, geminiOrchestratorPolicy, geminiOrchestratorSettings, isCaptured, orchestratorTurn, toolsetFrom, type GeminiServer } from '@shared/geminiOrchestrator'
import { claudeInstructions } from '@shared/workerInstructions'
import { agyMcpConfig, agyOrchestratorSettings } from './antigravity'
import { revisePlanMessage, reviewPlan as runPlanReview } from './planReview'
import { planFileOf, readPlanFile, writePlanFile } from './plans'
import { planTextOf, planVersions } from '@shared/plans'
import * as notion from './integrations/notion'
import { buildSystemPrompt } from '@shared/systemPrompt'
import { resolveOutputStyle } from '@shared/outputStyle'
import { onModelReported } from '@shared/modelSwitch'
import { limitFromEvent, limitFromText, type ChatPause } from '@shared/continueWork'
import type { InterruptReason } from '@shared/restart'
import { revertsFiles, snapshotsTurns } from '@shared/workspaceMode'
import { killLeftovers, killTree, snapshotTree, type Proc } from './processTree'
import { stoppedText } from '@shared/stop'
import { SUGGESTION_WAIT_MS, cleanSuggestion, resumesWork, waitsForSuggestion } from '@shared/promptSuggestion'
import { applyTaskEvent, budgetFor, chatSettings, goalCommand, goalFrom, permissionMode, questionReply, runningTasks } from './claudeOptions'

type Emit = (chatId: string, payload: { item?: ChatItem; chat?: Chat; permission?: PermissionRequest; permissionDone?: string; tasks?: BackgroundTask[]; compacting?: number | null; draft?: string }) => void

interface Running {
  abort: AbortController
  query?: { interrupt(): Promise<unknown>; stopTask?(taskId: string): Promise<void> }
  /** Sends another message into the running turn; false once the turn is ending. */
  push?: (text: string, images: string[], mode: 'steer' | 'queue') => boolean
  emit: Emit
  /** The Claude Code (or CLI provider) process running this turn. */
  pid?: number
  /** Set once someone pressed Stop. */
  stopping?: { at: number; by?: string; forced?: boolean; tree?: Proc[] }
  /** User messages queued to run after this turn ('queue' mode) that haven't started yet. */
  queued: Extract<ChatItem, { kind: 'user' }>[]
  /** Resolves once the turn has fully ended. */
  done: Promise<void>
  /** Ends the turn now, whatever the process is doing: the last step of a stop. */
  forceEnd: () => void
  /**
   * Set once the turn has ended and Claude Code is only working out a suggested next prompt. The chat
   * reads as idle; a new message or Stop closes the process with `endLinger` instead of waiting.
   */
  lingering?: boolean
  endLinger?: () => void
  /**
   * Set while Claude has answered but a background task it started is still running. The input stays
   * open so Stop on the task and new messages still reach Claude Code; the chat keeps reading as running.
   */
  waitingOnTasks?: boolean
}

/** After the last background task ends between turns, how long to wait for Claude Code to start a turn about it. */
export const taskTimings = { turnWaitMs: 15_000 }

/**
 * How long a stop waits at each step before trying something stronger: Claude Code's own interrupt
 * (what Esc does in the terminal), then closing the process, then killing it and everything it started.
 */
export const stopTimings = { interruptMs: 3000, closeMs: 5000, killMs: 4000 }

/** Chats whose last turn ended because someone pressed Stop. Cleared when the next turn starts. */
const stoppedChats = new Set<string>()

/** Claude Code's background tasks still running in each chat's turn. */
const liveTaskList = new Map<string, BackgroundTask[]>()
export function liveTasks(chatId: string): BackgroundTask[] {
  return liveTaskList.get(chatId) ?? []
}

/** When each chat's running turn started compacting the conversation, while it still is. */
const compactingSince = new Map<string, number>()
export function liveCompacting(chatId: string): number | undefined {
  return compactingSince.get(chatId)
}

/** True when the chat's last turn was stopped, so nothing should pick it up again on its own. */
export function wasStopped(chatId: string) {
  return stoppedChats.has(chatId)
}

/** Resolves to `fallback` if `p` hasn't settled within `ms`. */
function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      () => {
        clearTimeout(t)
        resolve(fallback)
      }
    )
  })
}

/** Iterates `source` until it ends or `forced` rejects, whichever comes first. */
export async function* untilForced<T>(source: AsyncIterable<T>, forced: Promise<never>): AsyncGenerator<T> {
  const it = source[Symbol.asyncIterator]()
  for (;;) {
    const next = await Promise.race([it.next(), forced])
    if (next.done) return
    yield next.value
  }
}

const running = new Map<string, Running>()
/** Advisor reviews in flight, per chat. */
const advising = new Map<string, AbortController>()

/** Marks advisor notes as sent or dismissed. For "send", returns the message to pass to the agent. */
export function resolveAdvice(chat: Chat, itemId: string, action: 'send' | 'dismiss'): { item: ChatItem; message?: string } {
  const item = store.chatItems(chat.id).find((x) => x.id === itemId)
  if (!item || item.kind !== 'advisor' || item.pending || item.silent) throw new Error('No advisor notes to act on')
  if (item.resolved) throw new Error('These notes were already handled')
  item.resolved = action === 'send' ? 'sent' : 'dismissed'
  store.upsertItem(chat.id, item)
  chat.advisorBlocker = false
  store.save()
  if (action !== 'send') return { item }
  const notes = item.text.split('\n')
  return { item, message: item.source === 'planReview' ? revisePlanMessage(notes) : steerMessage({ silent: false, blocker: !!item.blocker, notes }) }
}

/**
 * The text of a plan card. For the chat's latest plan that is the plan file as it is now, so edits the
 * person made in the plan document count; otherwise what the card showed.
 */
export function currentPlanText(items: ChatItem[], planItemId: string): string {
  const latest = planVersions(items).at(-1)
  if (latest?.id === planItemId) {
    const file = planFileOf(items)
    const now = file ? readPlanFile(file)?.trim() : ''
    if (now) return now
  }
  return planTextOf(items, planItemId)
}

/**
 * A chat's plan file now, and whether the person edited it after the agent last presented it: they
 * saved it from the plan document since the latest plan card, and it still differs from that card.
 * Changes Claude made itself don't count.
 */
export function readPlan(items: ChatItem[], editedAt?: number): { file: string | null; text: string | null; edited: boolean } {
  const file = planFileOf(items) ?? null
  const text = file ? readPlanFile(file) : null
  const shown = planVersions(items).at(-1)
  const edited = text !== null && !!shown && !!editedAt && editedAt > shown.ts && text.trim() !== shown.text.trim()
  return { file, text, edited }
}

export function writePlan(chat: Chat, text: string) {
  const file = planFileOf(store.chatItems(chat.id))
  if (!file) throw new Error('This chat has no plan file yet')
  writePlanFile(file, text)
  chat.planEditedAt = Date.now()
  store.save()
}

/** Plan reviews in flight, per chat. */
const reviewingPlans = new Map<string, AbortController>()

/**
 * Has fresh reviewers check the plan in an ExitPlanMode card. They see only the plan text and the repo,
 * never this chat, so they catch what the planning agent knows but didn't write down.
 */
export async function reviewPlan(chat: Chat, ws: Workspace, planItemId: string, env: Record<string, string>, emit: Emit) {
  if (reviewingPlans.has(chat.id)) throw new Error('The plan is already being reviewed')
  const items = store.chatItems(chat.id)
  const plan = items.find((x) => x.id === planItemId)
  const text = plan?.kind === 'tool' && plan.name === 'ExitPlanMode' ? currentPlanText(items, planItemId) : ''
  if (!text) throw new Error('No plan to review')
  const item: Extract<ChatItem, { kind: 'advisor' }> = { id: randomUUID(), kind: 'advisor', source: 'planReview', planItemId, text: '', pending: true, ts: Date.now() }
  const put = () => {
    store.upsertItem(chat.id, { ...item })
    emit(chat.id, { item: { ...item } })
  }
  put()
  const abort = new AbortController()
  reviewingPlans.set(chat.id, abort)
  try {
    const res = await runPlanReview(text, {
      cwd: ws.path,
      model: 'opus',
      env: { ...process.env, ...env },
      executable: claudeSdkExecutable(),
      signal: abort.signal
    })
    item.silent = res.silent
    item.blocker = res.blocker
    item.text = abort.signal.aborted ? 'Plan review stopped' : res.text
  } catch (e) {
    item.silent = true
    item.text = `Plan review failed: ${(e as Error).message || String(e)}`
  } finally {
    item.pending = false
    put()
    store.save()
    if (reviewingPlans.get(chat.id) === abort) reviewingPlans.delete(chat.id)
  }
}

// Tools that only read; asking about them would be noise.
const READ_ONLY_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'WebSearch', 'WebFetch', 'TodoWrite', 'TaskCreate', 'TaskGet', 'TaskList', 'TaskUpdate', 'Task', 'Agent', 'NotebookRead', 'BashOutput', 'ExitPlanMode', 'ToolSearch', 'Skill'])
for (const t of orchestrator.READ_ONLY) READ_ONLY_TOOLS.add(t)
const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])

type Answer = { decision: PermissionDecision; answers?: Record<string, string> }
const pending = new Map<string, { req: PermissionRequest; resolve: (a: Answer) => void }>()

/** Settles a pending ask. `answers` carries the picks for an AskUserQuestion card (question text -> answer). */
export function respondPermission(id: string, decision: PermissionDecision, answers?: Record<string, string>) {
  const p = pending.get(id)
  if (!p) return
  pending.delete(id)
  p.resolve({ decision, answers })
}

export function pendingPermissions(): PermissionRequest[] {
  return [...pending.values()].map((p) => p.req)
}

/**
 * Whether a call to a tool on a chat's always-ask list still needs the person's OK. The list overrides
 * the chat's permission setting, but not the person's own "Always allow" for that tool in this chat:
 * without that, a run of the same call (cloning eight repos) asks eight times.
 */
export function alwaysAskNeedsOk(alwaysAllow: string[] | undefined, toolName: string): boolean {
  return !alwaysAllow?.includes(toolName)
}

/** Whether a tool call needs the user's OK under a chat's permission setting. */
export function needsApproval(permission: Chat['permission'], alwaysAllow: string[] | undefined, toolName: string): boolean {
  if (!permission || permission === 'full') return false
  if (READ_ONLY_TOOLS.has(toolName) || alwaysAllow?.includes(toolName)) return false
  if (permission === 'edits' && EDIT_TOOLS.has(toolName)) return false
  return true
}

/**
 * Shows a permission card for a tool call and waits for the answer. "Always allow" is saved on the
 * chat and answers the same tool's other open cards. Any of `signals` aborting counts as deny.
 */
async function askPerson(chat: Chat, toolName: string, input: Record<string, unknown>, signals: AbortSignal[], emit: Emit, onAsk?: (chat: Chat, req: PermissionRequest) => void): Promise<Answer> {
  const req: PermissionRequest = { id: randomUUID(), chatId: chat.id, toolName, input }
  const answer = await new Promise<Answer>((resolve) => {
    pending.set(req.id, { req, resolve })
    const cancel = () => respondPermission(req.id, 'deny')
    for (const s of signals) s.addEventListener('abort', cancel, { once: true })
    emit(chat.id, { permission: req })
    onAsk?.(chat, req)
  })
  emit(chat.id, { permissionDone: req.id })
  if (answer.decision === 'always') {
    chat.alwaysAllow = [...new Set([...(chat.alwaysAllow ?? []), toolName])]
    store.save()
    // Calls made side by side are already waiting on their own cards: this answers them too.
    for (const p of [...pending.values()]) if (p.req.chatId === chat.id && p.req.toolName === toolName) respondPermission(p.req.id, 'allow')
  }
  return answer
}

/** Whether an orchestrator tool call may go ahead without asking, given the caller's allow and ask lists. */
export function toolOk(chat: Pick<Chat, 'permission' | 'alwaysAllow'>, toolName: string, autoAllow: Set<string>, alwaysAsk: Set<string>): boolean {
  return alwaysAsk.has(toolName) ? !alwaysAskNeedsOk(chat.alwaysAllow, toolName) : autoAllow.has(toolName) || !needsApproval(chat.permission, chat.alwaysAllow, toolName)
}

/** Slash commands the agent reported at startup, per workspace. */
export const reportedCommands = new Map<string, string[]>()

// The SDK is ESM-only; load it lazily from the CJS main bundle.
let sdk: Promise<typeof import('@anthropic-ai/claude-agent-sdk')> | null = null
const loadSdk = () => (sdk ??= import('@anthropic-ai/claude-agent-sdk'))

/** A clearer message when Claude Code isn't signed in. Sign-in always goes through Claude Code's own /login. */
export function authHint(text: string | undefined): string | null {
  return providerAuthHint('claude', text)
}

function stringifyResult(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((c: { type?: string; text?: string }) => (c?.type === 'text' ? c.text : `[${c?.type}]`))
      .join('\n')
  }
  return JSON.stringify(content)
}

export function isRunning(chatId: string) {
  const r = running.get(chatId)
  return !!r && !r.lingering
}

/** How many chats have a turn running, for "Restart to update" to wait on. */
export function runningCount() {
  return [...running.values()].filter((r) => !r.lingering).length
}

/** Set as the app quits, so the stopped turns say why and pick up on the next launch. */
let quitting: InterruptReason | null = null

/** Marks every running chat as cut off by a quit or restart. Call before stopAll(). */
export function markInterrupted(reason: InterruptReason) {
  quitting = reason
  const at = Date.now()
  for (const [id, r] of running) {
    // A chat someone was stopping stays stopped: the restart must not pick it back up.
    if (r.stopping) continue
    const chat = store.get().chats.find((c) => c.id === id)
    if (chat) chat.interrupted = { reason, at }
  }
  store.save()
}

/** Stops one background task of a running Claude turn. */
export async function stopTask(chatId: string, taskId: string) {
  const q = running.get(chatId)?.query
  if (!q?.stopTask) throw new Error('This chat has no running turn')
  await q.stopTask(taskId)
}

/**
 * Stops a chat's turn and resolves once it has ended. It shows "Stopping…" right away, asks Claude Code
 * to interrupt (as Esc does), and if that doesn't end the turn in time, closes the process, then
 * kills it and every process it started. `force` (Stop pressed again) skips straight to the kill.
 * `by` names who stopped it when it wasn't the person, such as the orchestrator.
 */
/** Closes a finished turn's process, killing it if it won't exit in time. */
async function closeLinger(r: Running) {
  r.endLinger?.()
  if (await within(r.done.then(() => true), stopTimings.closeMs, false)) return
  r.abort.abort()
  if (!(await within(r.done.then(() => true), stopTimings.killMs, false))) return forceStop(r)
}

export async function stop(chatId: string, opts: { force?: boolean; by?: string } = {}) {
  advising.get(chatId)?.abort()
  reviewingPlans.get(chatId)?.abort()
  const r = running.get(chatId)
  if (!r) return
  // The turn already ended; only its suggested next prompt was still coming. Closing the input usually
  // ends the process, but one kept alive (say by a background task) would hang archiving forever.
  if (r.lingering) return closeLinger(r)
  if (r.stopping) {
    if (opts.force) await forceStop(r)
    return r.done
  }
  r.stopping = { at: Date.now(), ...(opts.by ? { by: opts.by } : {}) }
  // Nothing more goes into this turn.
  r.push = () => false
  const chat = store.get().chats.find((c) => c.id === chatId)
  if (chat) {
    chat.stopping = r.stopping.at
    chat.interrupted = undefined
    store.save()
    r.emit(chat.id, { chat })
  }
  if (opts.force) return forceStop(r)
  const stopping = r.stopping
  // Claude already answered; only background tasks keep the process up. No turn is left to interrupt,
  // so close it now (taking the tasks with it) instead of waiting for a result that won't come.
  if (r.waitingOnTasks) {
    const tree = snapshotTree(r.pid).then((t) => (stopping.tree = t))
    r.abort.abort()
    if (!(await within(r.done.then(() => true), stopTimings.killMs, false))) return forceStop(r)
    await tree
    await killLeftovers(stopping.tree ?? [])
    return
  }
  // What the turn has running now, to clean up if closing it leaves anything behind.
  const tree = snapshotTree(r.pid).then((t) => (stopping.tree = t))
  if (!r.query || !(await within(r.query.interrupt().then(() => true), stopTimings.interruptMs, false))) r.abort.abort()
  if (!(await within(r.done.then(() => true), stopTimings.closeMs, false))) {
    r.abort.abort()
    if (!(await within(r.done.then(() => true), stopTimings.killMs, false))) return forceStop(r)
  }
  await tree
  if (r.abort.signal.aborted) await killLeftovers(stopping.tree ?? [])
}

/** Kills the turn's process and everything it started, and ends the turn without waiting on it. */
async function forceStop(r: Running) {
  r.stopping ??= { at: Date.now() }
  r.stopping.forced = true
  r.abort.abort()
  await killTree(r.pid, 'SIGKILL')
  if (r.stopping.tree) await killLeftovers(r.stopping.tree)
  r.forceEnd()
  await within(r.done, 2000, undefined)
}

function dataUrlToBlock(url: string) {
  const m = url.match(/^data:(image\/(?:png|jpeg|gif|webp));base64,(.+)$/)
  if (!m) return null
  return { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } }
}

function sdkUserMessage(text: string, images: string[], priority?: 'next' | 'later') {
  const content = images.length ? [...images.map(dataUrlToBlock).filter(Boolean), { type: 'text', text }] : text
  return { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, ...(priority ? { priority } : {}) }
}

/**
 * Streaming input for one turn: the first message, then any the person sends while it runs.
 * It stays open until the turn ends, because permission answers travel over the same channel.
 * `push` returns false once the turn is ending, when a new message has to wait for the next turn.
 */
function inputChannel(first: object, done: Promise<void>) {
  const queue: object[] = [first]
  let wake: (() => void) | null = null
  let closed = false
  void done.then(() => {
    closed = true
    wake?.()
  })
  async function* gen() {
    for (;;) {
      while (queue.length) yield queue.shift()!
      if (closed) return
      await new Promise<void>((r) => (wake = r))
      wake = null
    }
  }
  const push = (msg: object) => {
    if (closed) return false
    queue.push(msg)
    wake?.()
    return true
  }
  return { input: gen(), push }
}

/**
 * Sets up one orchestrator turn on Gemini: the orchestrator's tools (and add-on tools) are captured
 * from queryOptions and served over the local tool server with a token for this turn, Gemini CLI
 * gets a system settings file naming those servers with its write tools off, and the prompt carries
 * the orchestrator's instructions and memory. Tool calls ask the person as they would on Claude.
 */
async function geminiOrchestratorTurn(
  chat: Chat,
  prompt: string,
  newSession: boolean,
  signal: AbortSignal,
  emit: Emit,
  onAsk: ((chat: Chat, req: PermissionRequest) => void) | undefined,
  extraOptions: (sdk: Awaited<ReturnType<typeof loadSdk>>) => Record<string, unknown>
): Promise<{ prompt: string; cwd: string; readDirs: string[]; policyFiles: string[]; agySettings: Record<string, unknown>; env: Record<string, string>; onSessionStart: () => void; release: () => void }> {
  const opts = extraOptions(captureSdk(await loadSdk())) as Record<string, unknown> & {
    mcpServers?: Record<string, unknown>
    systemPrompt?: { append?: string }
    autoAllowTools?: string[]
    alwaysAskTools?: string[]
    turnPrefix?: string
    onSessionStart?: () => void
    readDirs?: string[]
  }
  const autoAllow = new Set(opts.autoAllowTools ?? [])
  const alwaysAsk = new Set(opts.alwaysAskTools ?? [])
  const ask = async (toolName: string, input: Record<string, unknown>) =>
    toolOk(chat, toolName, autoAllow, alwaysAsk) || (await askPerson(chat, toolName, input, [signal], emit, onAsk)).decision !== 'deny'
  const releases: (() => void)[] = []
  const servers: GeminiServer[] = []
  try {
    for (const server of Object.values(opts.mcpServers ?? {})) {
      if (!isCaptured(server)) continue
      const reg = await localMcp.register(toolsetFrom(server, { ask, signal }))
      releases.push(reg.release)
      servers.push({
        alias: geminiAlias(server.name),
        // The launcher runs the bridge on Choo Choo's own Electron, as plain Node (localMcp.launcherScript).
        command: reg.launcher,
        args: [],
        env: { CHOO_MCP_SOCKET: reg.socket, CHOO_MCP_TOKEN: reg.token },
        timeoutMs: (orchestrator.MAX_WAIT_MIN + 2) * 60_000
      })
    }
    // A folder of Choo Choo's own per chat (stable, so Gemini CLI can resume the session), never the repo.
    const cwd = join(localMcp.dataDir(), 'gemini', chat.id)
    mkdirSync(join(cwd, '.gemini'), { recursive: true, mode: 0o700 })
    writeFileSync(join(cwd, '.gemini', 'settings.json'), `${JSON.stringify(geminiOrchestratorSettings(servers), null, 2)}\n`, { mode: 0o600 })
    const policy = join(cwd, 'choo-orchestrator-policy.toml')
    writeFileSync(policy, geminiOrchestratorPolicy(), { mode: 0o600 })
    // The same servers for Antigravity CLI, which reads `.agents/mcp_config.json` in a trusted workspace.
    mkdirSync(join(cwd, '.agents'), { recursive: true, mode: 0o700 })
    writeFileSync(join(cwd, '.agents', 'mcp_config.json'), `${JSON.stringify(agyMcpConfig(servers.map((s) => ({ name: s.alias, command: s.command, args: s.args, env: s.env, timeoutMs: s.timeoutMs }))), null, 2)}\n`, { mode: 0o600 })
    const repoDirs = opts.readDirs ?? []
    // Auto: Antigravity's auto mode decides on commands (agyOrchestratorSettings); edit tools stay denied.
    const auto = store.get().settings.geminiProjectChatPermissions === 'auto'
    const turn = orchestratorTurn({ instructions: opts.systemPrompt?.append ?? '', repoDirs, lastHash: chat.orchestratorPromptHash, newSession, memoryPrefix: opts.turnPrefix, prompt, autoShell: auto })
    return {
      prompt: turn.text,
      cwd,
      readDirs: repoDirs,
      policyFiles: [policy],
      agySettings: agyOrchestratorSettings({ dir: cwd, servers: servers.map((s) => s.alias), auto }),
      // Our workspace settings only load in a trusted folder.
      env: { GEMINI_CLI_TRUST_WORKSPACE: 'true' },
      onSessionStart: () => {
        chat.orchestratorPromptHash = turn.hash
        opts.onSessionStart?.()
      },
      release: () => {
        for (const r of releases) r()
      }
    }
  } catch (e) {
    for (const r of releases) r()
    throw e
  }
}


/**
 * Sends a message into a running Claude turn. "steer" folds it in at the next tool step, as
 * Claude Code does when you type while it works; "queue" runs it after the current turn.
 * Returns false when there is no turn that can take it (not running, Codex, or just ending).
 */
export function pushMessage(chat: Chat, text: string, images: string[], mode: 'steer' | 'queue', emit: Emit): boolean {
  const r = running.get(chat.id)
  if (!r?.push || !r.push(text, images, mode)) return false
  const item: Extract<ChatItem, { kind: 'user' }> = { id: randomUUID(), kind: 'user', text, images: images.length ? images : undefined, ts: Date.now(), sentWhileRunning: mode }
  if (mode === 'queue') r.queued.push(item)
  store.upsertItem(chat.id, item)
  emit(chat.id, { item })
  return true
}

export async function send(
  chat: Chat,
  ws: Workspace,
  text: string,
  env: Record<string, string>,
  emit: Emit,
  onDone?: (chat: Chat) => void,
  images: string[] = [],
  onAsk?: (chat: Chat, req: PermissionRequest) => void,
  /** Builds extra query() options, such as the orchestrator's tools. */
  extraOptions?: (sdk: Awaited<ReturnType<typeof loadSdk>>) => Record<string, unknown>,
  opts: { fromAdvisor?: boolean; afterRestart?: boolean; noSuggestion?: boolean } = {}
) {
  // A finished turn still waiting on its suggested next prompt gives way to the new message.
  const prev = running.get(chat.id)
  // One kept alive (say by a background task) is closed, so the message never waits on it.
  if (prev?.lingering) await closeLinger(prev)
  if (running.has(chat.id)) throw new Error('Agent is already running in this chat')
  if (chat.remote)
    throw new Error(
      chat.remote.kind === 'cloud'
        ? 'This chat runs in the cloud. Bring it back first.'
        : chat.remote.kind === 'desktop'
          ? 'This chat is open in Claude desktop. Bring it back first.'
          : 'This chat is continuing on your phone. Bring it back first.'
    )
  const now = Date.now()
  const userItem: Extract<ChatItem, { kind: 'user' }> = {
    id: randomUUID(),
    kind: 'user',
    text,
    images: images.length ? images : undefined,
    ts: now,
    resumeAt: chat.lastUuid,
    ...(opts.fromAdvisor ? { fromAdvisor: true } : {}),
    ...(opts.afterRestart ? { afterRestart: true } : {})
  }
  // The message shows at once; the checkpoint (a `git add -A` into a side index) can take a while in a big checkout.
  store.upsertItem(chat.id, userItem)
  emit(chat.id, { item: userItem })
  // Orchestrator chats don't edit, and they run in the person's own checkout: no checkpoints there.
  // In place (experimental) there is none either: it would `git add -A` the person's whole checkout each turn.
  const checkpoint = ws.orchestrator || !snapshotsTurns(ws) ? undefined : ((await git.snapshot(ws.path)) ?? undefined)
  if (checkpoint) {
    userItem.checkpoint = checkpoint
    store.upsertItem(chat.id, userItem)
  }

  if (chat.title === 'New chat') chat.title = text.slice(0, 40).replace(/\s+/g, ' ').trim() || 'New chat'
  chat.status = 'running'
  chat.unread = false
  chat.advisorBlocker = false
  chat.interrupted = undefined
  chat.stopping = undefined
  chat.suggestion = undefined
  stoppedChats.delete(chat.id)
  // A new turn ends a pause; if this one stops on the limit too, it counts as a retry.
  const prevPause = chat.paused
  chat.paused = undefined
  let limitHit: ChatPause | null = null
  if (isClaudeModel(chat.model)) {
    const g = goalCommand(text)
    if (g === null) chat.goal = undefined
    else if (g) chat.goal = { condition: g, setAt: now, iterations: 0 }
  }
  store.save()
  emit(chat.id, { chat })

  const abort = new AbortController()
  let forceEnd = () => {}
  const forced = new Promise<never>((_, reject) => (forceEnd = () => reject(new Error('Stopped'))))
  forced.catch(() => {})
  let finishTurn = () => {}
  const r: Running = { abort, emit, queued: [], done: new Promise<void>((res) => (finishTurn = res)), forceEnd: () => forceEnd() }
  running.set(chat.id, r)
  // The tail of Claude Code's stderr, for the error when it exits early.
  let stderrTail = ''

  // Streaming text for the current assistant message, keyed by content-block index.
  let streamItem: Extract<ChatItem, { kind: 'assistant' }> | null = null
  let streamTimer: ReturnType<typeof setTimeout> | undefined
  let lastStreamEmit = 0
  const STREAM_THROTTLE_MS = 33
  const cancelStreamEmit = () => {
    if (streamTimer !== undefined) {
      clearTimeout(streamTimer)
      streamTimer = undefined
    }
  }
  const scheduleStreamEmit = () => {
    if (!streamItem) return
    const now = Date.now()
    const wait = STREAM_THROTTLE_MS - (now - lastStreamEmit)
    if (wait <= 0) {
      cancelStreamEmit()
      lastStreamEmit = now
      emit(chat.id, { item: { ...streamItem } })
    } else if (streamTimer === undefined) {
      streamTimer = setTimeout(() => {
        streamTimer = undefined
        if (!streamItem) return
        lastStreamEmit = Date.now()
        emit(chat.id, { item: { ...streamItem } })
      }, wait)
    }
  }
  let lastUuid: string | undefined
  // After a revert, fork the session at the kept point (or start fresh if nothing was kept).
  const forkAt = chat.forkAt
  const resume = forkAt === null ? undefined : chat.sdkSessionId
  chat.forkAt = undefined
  // A fresh or forked session has none of what earlier turns were given (see shared/usageSavings.ts).
  const providerSession = isClaudeModel(chat.model) ? resume : forkAt === null ? undefined : providerOfModel(chat.model) === 'google' ? chat.geminiSessionId : chat.codexThreadId
  if (!providerSession || forkAt) {
    chat.memoryHash = undefined
    chat.orchestratorPromptHash = undefined
  }
  const tools = new Map<string, Extract<ChatItem, { kind: 'tool' }>>()
  // A chat opened from a coworker's share starts with their transcript as context.
  const prompt = chat.handoff ? `${chat.handoff}\n\n${text}` : text
  chat.handoff = undefined
  let endTurn = () => {}
  const turnDone = new Promise<void>((r) => (endTurn = r))
  const put = (item: ChatItem) => {
    store.upsertItem(chat.id, item)
    emit(chat.id, { item })
  }
  let turnOk = false
  /** Run when the turn ends, however it ends. */
  const cleanups: (() => void)[] = []
  let lingerTimer: ReturnType<typeof setTimeout> | undefined
  let taskWaitTimer: ReturnType<typeof setTimeout> | undefined
  const stopWaitingOnTasks = () => {
    clearTimeout(taskWaitTimer)
    r.waitingOnTasks = false
  }

  try {
    if (!isClaudeModel(chat.model)) {
      const provider = providerOfModel(chat.model)
      const sessionId = forkAt === null ? undefined : provider === 'google' ? chat.geminiSessionId : chat.codexThreadId
      // An orchestrator chat on Gemini: its tools over the local tool server (shared/geminiOrchestrator.ts).
      const orch = extraOptions && provider === 'google' ? await geminiOrchestratorTurn(chat, prompt, !sessionId, abort.signal, emit, onAsk, extraOptions) : null
      if (orch) cleanups.push(orch.release)
      // A workspace's first turn carries the repo's CLAUDE.md, which Gemini and Codex don't read themselves.
      const rules = !orch && !sessionId && !ws.orchestrator ? claudeInstructions(ws.path, (p) => (existsSync(p) ? readFileSync(p, 'utf8') : null)) : ''
      const started = Date.now()
      const firstPrompt = orch?.prompt ?? (rules ? `${rules}\n\n${prompt}` : prompt)
      // Steering a Google chat: the CLIs take no message mid-turn from here, so a steered message
      // stops the running step (the process exits before the next starts) and the same conversation
      // resumes with it. Codex and queued messages still wait for the turn to end.
      const steered: { text: string; images: string[] }[] = []
      let run = new AbortController()
      const stopRun = () => run.abort()
      abort.signal.addEventListener('abort', stopRun)
      cleanups.push(() => abort.signal.removeEventListener('abort', stopRun))
      if (provider === 'google')
        r.push = (t, imgs, mode) => {
          if (mode !== 'steer' || abort.signal.aborted || r.stopping) return false
          steered.push({ text: t, images: imgs })
          run.abort()
          return true
        }
      let turnPrompt = firstPrompt
      let turnImages = images
      let res!: Awaited<ReturnType<typeof runCliProvider>>
      let turnSession = sessionId
      for (;;) {
        try {
          res = await runOnce()
        } catch (e) {
          if (!steered.length || abort.signal.aborted) throw e
          put({ id: randomUUID(), kind: 'note', text: `Stopped ${modelName(chat.model)}'s current step to take your message. The conversation continues from there.`, ts: Date.now() })
        }
        if (!steered.length || abort.signal.aborted) break
        const next = steered.splice(0)
        const said = next.map((m) => m.text).join('\n\n')
        const session = provider === 'google' ? chat.geminiSessionId : chat.codexThreadId
        // Nothing to resume if it stopped before the CLI started a session: send the first message too.
        turnPrompt = session ? said : `${firstPrompt}\n\n${said}`
        turnSession = session
        turnImages = next.flatMap((m) => m.images)
        run = new AbortController()
      }
      function runOnce() {
        return Promise.race([
        forced,
        runCliProvider({
          model: chat.model,
          cwd: orch?.cwd ?? ws.path,
          prompt: turnPrompt,
          effort: chat.effort,
          readOnly: !!chat.planMode,
          permission: chat.permission,
          additionalDirectories: orch ? [...new Set([...orch.readDirs, ...(chat.additionalDirectories ?? [])])] : chat.additionalDirectories,
          policyFiles: orch?.policyFiles,
          agySettings: orch?.agySettings,
          sessionId: turnSession,
          images: turnImages,
          env: orch ? { ...env, ...orch.env } : env,
          signal: run.signal,
          onSession: (id) => {
            if (provider === 'google') chat.geminiSessionId = id
            else chat.codexThreadId = id
            orch?.onSessionStart()
            store.save()
          },
          onModel: (reported) => {
            const change = onModelReported(store.chatItems(chat.id), chat.model, reported, chat.reportedModel, randomUUID(), Date.now())
            if (change && 'put' in change) put(change.put)
            chat.reportedModel = reported
            store.save()
          },
          onSpawn: (pid) => (r.pid = pid),
          put
        })
        ])
      }
      put({ id: randomUUID(), kind: 'result', ok: res.ok, durationMs: res.durationMs ?? Date.now() - started, ts: Date.now() })
      turnOk = res.ok
      chat.status = 'idle'
      return
    }
    const sdkMod = await loadSdk()
    // With Claude Code set to Newest, which binary runs depends on your installed claude's version (read once at launch).
    await installedClaudeRead()
    const { query } = sdkMod
    const { settings, repos } = store.get()
    const extras = settings.extras
    const style = resolveOutputStyle(chat.outputStyle, settings)
    const appended = [systemAppend(extras, !!chat.planMode), style.append].filter(Boolean).join('\n\n')
    const systemPrompt = buildSystemPrompt(settings.systemPrompt, repos.find((x) => x.id === ws.repoId)?.systemPrompt, appended)
    // `autoAllowTools` is ours, not the SDK's: tools the caller vouches for as read-only.
    // `alwaysAskTools`: tools that need the person's OK even when the chat allows everything.
    // `turnPrefix`: context for Claude sent ahead of this turn's message but not shown in the chat.
    // `onSessionStart`: runs once Claude Code reports the session started.
    const { autoAllowTools, alwaysAskTools, turnPrefix, onSessionStart, readDirs, ...extra } = (extraOptions?.(sdkMod) ?? {}) as Record<string, unknown> & {
      autoAllowTools?: string[]
      alwaysAskTools?: string[]
      turnPrefix?: string
      onSessionStart?: () => void
      readDirs?: string[]
    }
    // An orchestrator chat reads its project's repos and extra folders as well as its own checkout.
    const extraDirs = [...new Set([...(chat.additionalDirectories ?? []), ...(readDirs ?? [])])].filter((d) => d !== ws.path)
    const autoAllow = new Set(autoAllowTools ?? [])
    const alwaysAsk = new Set(alwaysAskTools ?? [])
    const canUseTool = async (toolName: string, input: Record<string, unknown>, opts: { signal: AbortSignal; suggestions?: unknown[] }) => {
      if (toolName === 'ExitPlanMode' && chat.planMode) {
        // The plan card asks the user; the agent must not start building on its own.
        return { behavior: 'deny', message: 'The plan is shown to the user for approval. Stop here and wait for their reply.' }
      }
      // A question for the user always goes to the user, whatever the permission setting:
      // allowing it without answers makes Claude carry on as if nobody replied.
      const question = toolName === 'AskUserQuestion'
      const ok = toolOk(chat, toolName, autoAllow, alwaysAsk)
      if (!question && ok) return { behavior: 'allow', updatedInput: input }
      const { decision, answers } = await askPerson(chat, toolName, input, [opts.signal, abort.signal], emit, onAsk)
      if (question) return questionReply(input, decision, answers)
      if (decision === 'deny') return { behavior: 'deny', message: 'The user declined this tool call.' }
      return { behavior: 'allow', updatedInput: input }
    }
    const session = chatSettings(chat, extras, style.style)
    const budget = budgetFor(chat, settings)
    // Turns nobody typed, such as automatic updates, skip the suggested next prompt (usage savings).
    const suggest = settings.promptSuggestions !== false && !opts.noSuggestion
    const tasks = new Map<string, BackgroundTask>()
    const mcpServers: Record<string, unknown> = { ...(extra.mcpServers as Record<string, unknown> | undefined) }
    if (store.get().settings.notionAgentTools) {
      const server = await notion.agentServer()
      if (server) mcpServers.notion = server
    }
    const first = expandShortcuts(prompt, extras)
    const channel = inputChannel(sdkUserMessage(turnPrefix ? `${turnPrefix}\n\n${first}` : first, images), turnDone)
    const pushInput: NonNullable<Running['push']> = (t, imgs, mode) => {
      const ok = channel.push(sdkUserMessage(expandShortcuts(t, extras), imgs, mode === 'steer' ? 'next' : 'later'))
      // A message sent while only background tasks run starts a new turn, which ends with its own result.
      if (ok) stopWaitingOnTasks()
      return ok
    }
    r.push = pushInput
    const q = query({
      prompt: channel.input as never,
      options: {
        pathToClaudeCodeExecutable: claudeSdkExecutable(),
        cwd: ws.path,
        model: chat.model,
        effort: chat.effort,
        resume,
        ...(forkAt ? { resumeSessionAt: forkAt, forkSession: true } : {}),
        additionalDirectories: extraDirs.length ? extraDirs : undefined,
        // Conductor runs agents unattended inside an isolated worktree.
        permissionMode: permissionMode(chat),
        allowDangerouslySkipPermissions: true,
        canUseTool,
        includePartialMessages: true,
        abortController: abort,
        settingSources: ['user', 'project', 'local'],
        agents: enabledSubagents(extras),
        // Always Claude Code's own prompt unless the user replaced it; the SDK's default is a bare one.
        systemPrompt,
        // Newer models (Opus 5.5 and up) leave out the task-list tools unless asked. Turn them on so
        // sessions and their subagents keep a visible checklist, as on older models.
        env: { ...process.env, CLAUDE_CODE_ENABLE_TODO_TOOLS: '1', ...session.env, ...env },
        // Claude Code advisor, fast mode and output style for this chat.
        ...(session.settings ? { settings: session.settings } : {}),
        ...(budget ? { maxBudgetUsd: budget } : {}),
        // Claude Code's suggested next prompt, sent after each turn's result (shared/promptSuggestion.ts).
        ...(suggest ? { promptSuggestions: true } : {}),
        // Spawned here rather than by the SDK so a stop that hangs can kill the process and what it started.
        spawnClaudeCodeProcess: (o: { command: string; args: string[]; cwd?: string; env: NodeJS.ProcessEnv; signal: AbortSignal }) => {
          // The same call the SDK makes itself: the Claude Code binary by absolute path (or node/bun for a
          // script build), with the SDK's own arguments, and no shell, so nothing in them is interpreted.
          const runtime = o.command === 'node' || o.command === 'bun'
          if (!runtime && !(isAbsolute(o.command) && existsSync(o.command))) throw new Error(`Claude Code not found at ${o.command}`)
          const child = spawn(o.command, o.args, { cwd: o.cwd, env: o.env, signal: o.signal, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false })
          child.on('error', () => {})
          child.stderr.on('data', (d) => (stderrTail = (stderrTail + d).slice(-4000)))
          r.pid = child.pid
          return child
        },
        ...extra,
        ...(Object.keys(mcpServers).length ? { mcpServers } : {})
      } as never
    })
    r.query = q

    let stopEnded = false
    for await (const msg of untilForced(q as AsyncIterable<any>, forced)) {
      if ((msg.type === 'assistant' || msg.type === 'user') && msg.uuid) lastUuid = msg.uuid
      // The result wasn't the end: Claude is working again, so the turn is running and takes messages.
      if (r.lingering && resumesWork(msg)) {
        clearTimeout(lingerTimer)
        r.lingering = false
        r.endLinger = undefined
        r.push = pushInput
        chat.status = 'running'
        chat.unread = false
        store.save()
        emit(chat.id, { chat })
      }
      if (applyTaskEvent(tasks, msg)) {
        liveTaskList.set(chat.id, runningTasks(tasks))
        emit(chat.id, { tasks: runningTasks(tasks) })
        // The last task is done. Claude Code usually starts a turn to report on it; if it doesn't, end here.
        if (r.waitingOnTasks && !runningTasks(tasks).length) {
          clearTimeout(taskWaitTimer)
          taskWaitTimer = setTimeout(() => {
            r.waitingOnTasks = false
            endTurn()
          }, taskTimings.turnWaitMs)
        }
      }
      // Claude is working on its own again (say, reporting on a finished task): that turn ends with a result.
      if (r.waitingOnTasks && resumesWork(msg)) stopWaitingOnTasks()
      switch (msg.type) {
        case 'rate_limit_event':
          limitHit = limitFromEvent(msg, Date.now()) ?? limitHit
          break
        case 'active_goal':
          chat.goal = goalFrom(msg.value)
          store.save()
          emit(chat.id, { chat })
          break
        case 'system':
          if (msg.subtype === 'init') {
            if (msg.session_id) chat.sdkSessionId = msg.session_id
            onSessionStart?.()
            if (Array.isArray(msg.slash_commands)) reportedCommands.set(ws.id, msg.slash_commands)
            if (typeof msg.model === 'string' && msg.model) {
              const change = onModelReported(store.chatItems(chat.id), chat.model, msg.model, chat.reportedModel, randomUUID(), Date.now())
              if (change && 'put' in change) put(change.put)
              chat.reportedModel = msg.model
            }
            store.save()
          } else if (msg.subtype === 'compact_boundary') {
            // Compaction may summarize away memory sent with an earlier turn; send it again next turn.
            chat.memoryHash = undefined
            store.save()
            if (compactingSince.delete(chat.id)) emit(chat.id, { compacting: null })
          } else if (msg.subtype === 'status') {
            // Claude Code reports 'compacting' while it summarizes the conversation, then another status.
            if (msg.status === 'compacting') {
              if (!compactingSince.has(chat.id)) {
                compactingSince.set(chat.id, Date.now())
                emit(chat.id, { compacting: compactingSince.get(chat.id) })
              }
            } else if (compactingSince.delete(chat.id)) emit(chat.id, { compacting: null })
          } else if (msg.subtype === 'commands_changed' && Array.isArray(msg.commands)) {
            reportedCommands.set(ws.id, msg.commands.map((c: { name: string }) => c.name))
          }
          break
        case 'stream_event': {
          // Subagent text isn't shown; its result arrives on the Agent tool call.
          if (msg.parent_tool_use_id) break
          const ev = msg.event
          if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
            if (!streamItem) {
              streamItem = { id: randomUUID(), kind: 'assistant', text: '', streaming: true, ts: Date.now() }
            }
            streamItem.text += ev.delta.text
            scheduleStreamEmit()
          }
          break
        }
        case 'assistant': {
          const parentId: string | undefined = msg.parent_tool_use_id ?? undefined
          if (msg.error === 'rate_limit' && !parentId && !limitHit) {
            const text = (msg.message?.content ?? []).map((b: { type?: string; text?: string }) => (b.type === 'text' ? b.text : '')).join('')
            limitHit = limitFromText(text, Date.now())
          }
          for (const block of msg.message?.content ?? []) {
            if (block.type === 'text' && block.text) {
              if (parentId) continue
              cancelStreamEmit()
              const item: ChatItem = streamItem
                ? { ...streamItem, text: block.text, streaming: false }
                : { id: randomUUID(), kind: 'assistant', text: block.text, ts: Date.now() }
              streamItem = null
              put(item)
            } else if (block.type === 'tool_use') {
              cancelStreamEmit()
              streamItem = null
              const item: Extract<ChatItem, { kind: 'tool' }> = {
                id: block.id,
                kind: 'tool',
                name: block.name,
                input: block.input,
                ...(parentId ? { parentId } : {}),
                ts: Date.now()
              }
              tools.set(block.id, item)
              put(item)
            } else if (block.type === 'server_tool_use' && block.name === 'advisor') {
              // Claude Code's advisor runs on Anthropic's side; show the consultation as a card.
              cancelStreamEmit()
              streamItem = null
              const item: Extract<ChatItem, { kind: 'tool' }> = {
                id: block.id,
                kind: 'tool',
                name: BUILTIN_ADVISOR_TOOL,
                input: {},
                ...(parentId ? { parentId } : {}),
                ts: Date.now()
              }
              tools.set(block.id, item)
              put(item)
            } else if (block.type === 'advisor_tool_result') {
              const t = tools.get(block.tool_use_id)
              if (!t) continue
              const r = builtinAdvisorResult(block.content)
              t.result = r.text
              t.isError = r.isError
              put({ ...t })
            }
          }
          break
        }
        case 'user': {
          const content = msg.message?.content
          if (!Array.isArray(content)) break
          for (const block of content) {
            if (block.type !== 'tool_result') continue
            const t = tools.get(block.tool_use_id)
            if (!t) continue
            t.result = stringifyResult(block.content).slice(0, 20000)
            t.isError = !!block.is_error
            put({ ...t })
          }
          break
        }
        case 'result': {
          const queuedLeft = msg.queued_turn_count ?? 0
          if (r.stopping) {
            // Stopped: end here, and close the process if messages are queued so none starts a new turn.
            endTurn()
            if (queuedLeft > 0 || r.queued.length) abort.abort()
            if (msg.session_id) chat.sdkSessionId = msg.session_id
            stopEnded = true
            break
          }
          // The next queued message starts now; the rest still wait.
          r.queued = (queuedLeft > 0 ? r.queued.slice(-queuedLeft) : r.queued).slice(1)
          turnOk = msg.subtype === 'success' && !msg.is_error
          // Closing the input now would leave a background task running out of reach: its Stop and any new
          // message need the input. Keep it open, and the chat running, until the tasks end.
          const tasksRunning = runningTasks(tasks).length > 0
          // A message queued while this turn ran gets its own turn and result; keep the input open for it.
          if (waitsForSuggestion({ enabled: suggest, resumed: !!resume, ok: turnOk, planMode: !!chat.planMode, stopping: false, queued: queuedLeft > 0, tasksRunning })) {
            // Closing the input now would cancel the suggested next prompt that follows the result. The
            // turn is over for everyone else: the chat reads as idle and a new message takes over.
            r.lingering = true
            r.push = () => false
            r.endLinger = () => {
              clearTimeout(lingerTimer)
              endTurn()
            }
            lingerTimer = setTimeout(r.endLinger, SUGGESTION_WAIT_MS)
            chat.status = 'idle'
          } else if (tasksRunning && !(queuedLeft > 0)) r.waitingOnTasks = true
          else if (!(queuedLeft > 0)) endTurn()
          // Claude Code only ends a turn under an active /goal once the goal is met or cleared.
          if (turnOk && chat.goal) chat.goal = undefined
          if (!turnOk) {
            limitHit ??= limitFromText(typeof msg.result === 'string' ? msg.result : (msg.errors ?? []).join('\n'), Date.now())
            const hint = authHint(typeof msg.result === 'string' ? msg.result : (msg.errors ?? []).join('\n'))
            if (hint) put({ id: randomUUID(), kind: 'error', text: hint, ts: Date.now() })
            if (msg.subtype === 'error_max_budget_usd' && budget)
              put({ id: randomUUID(), kind: 'error', text: `Stopped at this chat's spend cap of $${budget}. Raise or remove it in the model menu to keep going.`, ts: Date.now() })
          }
          put({
            id: randomUUID(),
            kind: 'result',
            ok: msg.subtype === 'success' && !msg.is_error,
            costUsd: msg.total_cost_usd,
            durationMs: msg.duration_ms,
            turns: msg.num_turns,
            ts: Date.now()
          })
          if (msg.session_id) chat.sdkSessionId = msg.session_id
          {
            // Remember the main model's context window for the usage graph.
            const usage = Object.entries((msg.modelUsage ?? {}) as Record<string, { contextWindow?: number; outputTokens?: number }>)
            const main = usage.find(([k]) => k.includes(chat.model)) ?? usage.sort((a, b) => (b[1].outputTokens ?? 0) - (a[1].outputTokens ?? 0))[0]
            if (main?.[1].contextWindow) chat.contextWindow = main[1].contextWindow
          }
          if (r.lingering) {
            chat.unread = true
            store.save()
            emit(chat.id, { chat })
          }
          break
        }
        case 'prompt_suggestion': {
          const s = cleanSuggestion(msg.suggestion)
          if (s && !msg.parent_tool_use_id) {
            chat.suggestion = s
            store.save()
            emit(chat.id, { chat })
          }
          // Nothing else comes after it: let the process go.
          if (r.lingering) r.endLinger?.()
          break
        }
      }
      // The stopped turn has ended: whatever Claude Code sends after this isn't shown.
      if (stopEnded) break
    }
    chat.status = 'idle'
  } catch (e) {
    const aborted = abort.signal.aborted || !!r.stopping
    if (!aborted) limitHit ??= limitFromText((e as Error).message, Date.now())
    chat.status = aborted || limitHit ? 'idle' : 'error'
    // A stop gets its own marker below. A finished turn closed while lingering already showed its result.
    if (!r.stopping && !r.lingering) {
      const raw = (e as Error).message || String(e)
      const detail = /exited with code/i.test(raw) && stderrTail.trim() ? `${raw}: ${stderrTail.trim().split('\n').slice(-3).join('\n')}` : raw
      put({
        id: randomUUID(),
        kind: 'error',
        text: aborted ? (quitting ? 'Cut off by the restart. This picks up when Choo Choo opens again.' : 'Stopped') : providerAuthHint(providerOfModel(chat.model), detail) ?? detail,
        ts: Date.now()
      })
    }
  } finally {
    for (const c of cleanups.splice(0)) c()
    clearTimeout(lingerTimer)
    stopWaitingOnTasks()
    endTurn()
    // Closing a finished turn's process (closeLinger) isn't a stop: no Stopped marker.
    const stopped = r.lingering ? undefined : r.stopping
    if (r.stopping) chat.status = 'idle'
    liveTaskList.delete(chat.id)
    emit(chat.id, { tasks: [] })
    if (compactingSince.delete(chat.id)) emit(chat.id, { compacting: null })
    for (const [id, p] of pending) if (p.req.chatId === chat.id) respondPermission(id, 'deny')
    cancelStreamEmit()
    if (streamItem) put({ ...streamItem, streaming: false })
    // Tool calls the stop cut off (a subagent's too) would otherwise spin forever.
    if (abort.signal.aborted || stopped) for (const t of tools.values()) if (t.result === undefined) put({ ...t, result: quitting && !stopped ? 'Cut off by the restart' : 'Stopped', isError: true })
    running.delete(chat.id)
    if (stopped) {
      // Queued messages that never ran go back in the message box.
      const unsent = r.queued
      for (const u of unsent) put({ ...u, unsent: true })
      put({ id: randomUUID(), kind: 'note', stopped: true, text: stoppedText({ by: stopped.by, forced: stopped.forced, unsent: unsent.length }), ts: Date.now() })
      if (unsent.length) emit(chat.id, { draft: unsent.map((u) => u.text).join('\n\n') })
      chat.stopping = undefined
      stoppedChats.add(chat.id)
    }
    // Stopped on a plan usage limit: Continue work queues it to resume after the reset. Not after a stop.
    if (limitHit && !turnOk && !abort.signal.aborted && !stopped) chat.paused = { ...limitHit, ...(prevPause ? { retries: (prevPause.retries ?? 0) + 1 } : {}) }
    if (lastUuid) chat.lastUuid = lastUuid
    chat.unread = true
    store.save()
    emit(chat.id, { chat })
    finishTurn()
    onDone?.(chat)
  }
  if (turnOk && !abort.signal.aborted && !r.stopping && store.get().settings.extras.advisor) {
    await advise(chat, ws, userItem.id, env, emit, (msg) => send(chat, ws, msg, env, emit, onDone, [], onAsk, extraOptions, { fromAdvisor: true }), !opts.fromAdvisor)
  }
}

/** Has the advisor review the turn that started at `fromItemId`, and passes blockers back if allowed. */
async function advise(
  chat: Chat,
  ws: Workspace,
  fromItemId: string,
  env: Record<string, string>,
  emit: Emit,
  followUp: (text: string) => Promise<void>,
  maySteer: boolean
) {
  const extras = store.get().settings.extras
  if (chat.advisor === false) return
  const list = store.chatItems(chat.id)
  const start = list.findIndex((x) => x.id === fromItemId)
  const turn = start < 0 ? [] : list.slice(start)
  if (!turn.some((x) => x.kind === 'assistant' || x.kind === 'tool')) return
  const item: Extract<ChatItem, { kind: 'advisor' }> = { id: randomUUID(), kind: 'advisor', text: '', pending: true, ts: Date.now() }
  const put = () => {
    store.upsertItem(chat.id, { ...item })
    emit(chat.id, { item: { ...item } })
  }
  put()
  const abort = new AbortController()
  advising.set(chat.id, abort)
  try {
    const advice = await runAdvisor({
      transcript: renderTurn(turn),
      cwd: ws.path,
      model: extras.advisorModel,
      env: { ...process.env, ...env },
      executable: claudeSdkExecutable(),
      signal: abort.signal
    })
    item.pending = false
    item.silent = advice.silent
    item.blocker = advice.blocker
    item.text = advice.silent ? 'No concerns' : advice.notes.join('\n')
    put()
    if (advice.blocker && !running.has(chat.id)) {
      chat.advisorBlocker = true
      emit(chat.id, { chat })
    }
    store.save()
    // One automatic follow-up per user message, and only if the user hasn't started a new turn.
    if (advice.blocker && maySteer && extras.advisorSteer && !running.has(chat.id)) {
      item.resolved = 'sent'
      put()
      await followUp(steerMessage(advice))
    }
  } catch (e) {
    item.pending = false
    item.silent = true
    item.text = abort.signal.aborted ? 'Advisor stopped' : `Advisor failed: ${(e as Error).message || String(e)}`
    put()
    store.save()
  } finally {
    if (advising.get(chat.id) === abort) advising.delete(chat.id)
  }
}


/** Rewinds a chat to just before `itemId`: restores the files and forks the conversation there. */
export async function revert(chat: Chat, ws: Workspace, itemId: string): Promise<string> {
  await stop(chat.id)
  const list = store.chatItems(chat.id)
  const i = list.findIndex((x) => x.id === itemId)
  const item = list[i]
  if (!item || item.kind !== 'user') throw new Error('Can only revert to a message you sent')
  // Restoring runs git reset --hard and git clean: never in a person's own checkout, whatever the item holds.
  if (revertsFiles(ws) && item.checkpoint) await git.restore(ws.path, item.checkpoint)
  list.splice(i)
  const note: ChatItem = {
    id: randomUUID(),
    kind: 'note',
    text: revertsFiles(ws) ? 'Reverted files and conversation to before this message' : 'Reverted the conversation to before this message. Files were left as they are (in-place workspace)',
    ts: Date.now()
  }
  store.upsertItem(chat.id, note)
  chat.forkAt = item.resumeAt ?? null
  chat.lastUuid = item.resumeAt
  store.save()
  return item.text
}

export function stopAll() {
  for (const a of advising.values()) a.abort()
  for (const a of reviewingPlans.values()) a.abort()
  for (const r of running.values()) {
    r.abort.abort()
    // The app is going away: don't leave a process behind that ignored the close.
    if (r.stopping) void killTree(r.pid, 'SIGKILL')
  }
}
