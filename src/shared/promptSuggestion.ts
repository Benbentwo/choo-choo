/**
 * Suggested next prompts: Claude Code's own prediction of what the person will type next, from the
 * Agent SDK's `promptSuggestions` option. It arrives as a `prompt_suggestion` message shortly after a
 * turn's `result`, at most one per turn, and reuses that turn's prompt cache, so it costs next to
 * nothing. The composer shows it as ghost text; Tab puts it in the box.
 */

/**
 * How long a finished turn keeps Claude Code open for its suggestion. Closing the input right after
 * the result cancels it, so the process stays up this long at most; the chat already reads as idle.
 */
export const SUGGESTION_WAIT_MS = 10_000

/**
 * Whether a finished turn should wait for a suggestion. Claude Code skips the first turn of a session,
 * failed turns and plan mode, so there is nothing to wait for then.
 */
export function waitsForSuggestion(t: { enabled: boolean; resumed: boolean; ok: boolean; planMode: boolean; stopping: boolean; queued: boolean; tasksRunning?: boolean }): boolean {
  // A background task still running keeps the turn open instead (see waitingOnTasks in main/agent.ts).
  return t.enabled && t.resumed && t.ok && !t.planMode && !t.stopping && !t.queued && !t.tasksRunning
}

/** A suggestion as the composer shows it: one line, trimmed. Empty means none. */
export function cleanSuggestion(s: unknown): string {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 500) : ''
}

/** The suggestion shows (and Tab takes it) only while the box is empty and Claude isn't working. */
export function shownSuggestion(suggestion: string | undefined, text: string, running: boolean, enabled: boolean): string {
  if (!enabled || running || !suggestion || text.trim()) return ''
  return suggestion
}
