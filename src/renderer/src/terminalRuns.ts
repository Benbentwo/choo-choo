import { useSyncExternalStore } from 'react'
import type { TerminalRun } from '@shared/types'

/** Runs started with Run in terminal, as the main process reports them. Code blocks read their status here. */
const runs = new Map<string, TerminalRun>()
const listeners = new Set<() => void>()
let version = 0
let started = false

function start() {
  if (started) return
  started = true
  const put = (r: TerminalRun) => {
    runs.set(r.id, r)
    version++
    for (const l of listeners) l()
  }
  window.api.onTerminalRun(put)
  void window.api.terminalRuns().then((all) => all.forEach(put))
}

/** The latest run of `command` from this chat message, if any. */
export function useLatestRun(itemId: string | undefined, command: string | undefined): TerminalRun | undefined {
  useSyncExternalStore(
    (cb) => {
      start()
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => version
  )
  if (!itemId || !command) return undefined
  let latest: TerminalRun | undefined
  for (const r of runs.values()) if (r.itemId === itemId && r.command === command && (!latest || r.startedAt >= latest.startedAt)) latest = r
  return latest
}
