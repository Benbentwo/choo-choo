/**
 * Usage savings for project threads (docs/prd/usage-savings.md). Pure helpers; the orchestrator
 * (src/main/orchestrator.ts) and the automatic updates (src/main/index.ts) use them when
 * Settings.usageSavings is on, which it is unless turned off.
 */

/** Added to a task the orchestrator starts, so the workspace ends with something short to hand back. */
export const HANDOFF_REPORT = [
  'When you finish, end your last message with a short handoff report for the orchestrator that started you (under 200 words):',
  '- Status: done, blocked or needs a decision.',
  '- What changed, and the pull request link if there is one.',
  '- Tests and checks you ran, and their results.',
  '- Anything left, and questions for the person.'
].join('\n')

export function withHandoffReport(task: string): string {
  return `${task.trimEnd()}\n\n${HANDOFF_REPORT}`
}

/** A short, stable hash of the memory text (FNV-1a), to tell whether a session already has this version. */
export function memoryHash(memory: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < memory.length; i++) {
    h ^= memory.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return `${(h >>> 0).toString(16)}:${memory.length}`
}

/**
 * The memory block for the start of a turn, or nothing when the session already has this version.
 * A new session (no resume) always gets it. Keeping memory out of the system prompt means one
 * thread saving memory no longer changes every other thread's prompt, which would make each of
 * them rebuild its prompt cache on its next turn.
 */
export function memoryTurnPrefix(o: { memory: string; path: string; lastHash?: string; newSession: boolean }): { prefix?: string; hash: string } {
  const hash = memoryHash(o.memory)
  if (!o.newSession && o.lastHash === hash) return { hash }
  const body = o.memory.trim() || '(empty)'
  return {
    hash,
    prefix: [
      `<project-memory path="${o.path}">`,
      'Choo Choo attaches the current memory file here because it changed or this conversation is new. It replaces any earlier copy. It is not part of the message below.',
      '',
      body,
      '</project-memory>'
    ].join('\n')
  }
}

/** How long a finished workspace's update may wait for the rest of its batch. */
export const MAX_BATCH_WAIT_MS = 20 * 60_000

/**
 * Whether to hold an automatic update until the other workspaces reporting to the same chat finish.
 * Never holds an error, and never longer than MAX_BATCH_WAIT_MS after the first one finished.
 */
export function holdUpdate(o: { finished: { state: 'finished' | 'error'; at: number }[]; othersRunning: number; now: number }): { hold: false } | { hold: true; recheckInMs: number } {
  if (!o.finished.length || !o.othersRunning) return { hold: false }
  if (o.finished.some((f) => f.state === 'error')) return { hold: false }
  const first = Math.min(...o.finished.map((f) => f.at))
  const left = first + MAX_BATCH_WAIT_MS - o.now
  if (left <= 0) return { hold: false }
  return { hold: true, recheckInMs: left }
}


/**
 * How long Claude Code keeps a subscriber's prompt cache (one hour). A turn that starts later pays to
 * write the whole conversation into the cache again, so that is when a fresh session costs nothing extra.
 */
export const CACHE_IDLE_MS = 60 * 60_000

/** Below this a conversation is cheap to rebuild, and keeping it whole is worth more than a recap. */
export const FRESH_SESSION_MIN_TOKENS = 40_000

/**
 * Whether an orchestrator chat's next turn should start a fresh session with a recap instead of
 * resuming: its cache has expired, so the whole conversation would be written again, and the
 * conversation is long enough for that to cost far more than a recap does.
 */
export function freshSessionDue(o: { idleMs: number; contextTokens?: number | null }): boolean {
  return o.idleMs >= CACHE_IDLE_MS && (o.contextTokens ?? 0) >= FRESH_SESSION_MIN_TOKENS
}

type RecapItem = { kind: string; text?: string }

const RECAP_MESSAGE_CHARS = 1500
const RECAP_CHARS = 12_000

/**
 * What a fresh session is told about the conversation before it: the latest messages from the
 * person and Claude, oldest first, without tool calls, within a fixed size. Built from the chat's
 * own items, so it costs no model call. Live state (workspaces, pull requests) comes from tools.
 */
export function sessionRecap(o: { title: string; items: RecapItem[]; maxChars?: number }): string {
  const max = o.maxChars ?? RECAP_CHARS
  const lines: string[] = []
  let used = 0
  for (let i = o.items.length - 1; i >= 0; i--) {
    const it = o.items[i]
    if ((it.kind !== 'user' && it.kind !== 'assistant') || !it.text?.trim()) continue
    let body = it.text.trim()
    if (body.length > RECAP_MESSAGE_CHARS) body = `${body.slice(0, RECAP_MESSAGE_CHARS)}…`
    const line = `${it.kind === 'user' ? 'Message' : 'You'}: ${body}`
    if (used + line.length > max) break
    lines.unshift(line)
    used += line.length + 2
  }
  return [
    `<earlier-conversation title="${o.title.replace(/"/g, "'")}">`,
    'Choo Choo started a new session for this conversation to save usage: the earlier one was long and had been idle for over an hour. These are its latest messages, oldest first, without tool calls. Check list_workspaces, read_workspace and pr_status for where its work stands now.',
    '',
    lines.length ? lines.join('\n\n') : '(no messages)',
    '</earlier-conversation>'
  ].join('\n')
}
