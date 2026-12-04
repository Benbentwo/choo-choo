import { useEffect, useState } from 'react'
import { DEFAULT_DUET, DISPATCHER_NAME, normalizeDuet, type DuetSettings, type DuetStatus } from '@shared/duet'
import { reportError, useStore } from '../store'
import { TerminalView } from './TerminalView'

const STATE_LABEL: Record<DuetStatus['state'], string> = {
  off: 'Off',
  starting: 'Starting…',
  connected: 'Connected',
  waiting: 'Needs you',
  stopped: 'Stopped'
}

/**
 * Settings › Integrations › Claude Duet: runs the dispatcher, a Remote Control session with Choo
 * Choo tools that Claude Duet can hand work to. See shared/duet.ts and docs/prd/claude-duet.md.
 */
export function DuetSettingsBlock() {
  const raw = useStore((s) => s.settings.duet)
  const repos = useStore((s) => s.repos)
  const d = normalizeDuet(raw ?? DEFAULT_DUET)
  const status = useDuetStatus()
  const [showTerm, setShowTerm] = useState(false)
  const save = async (patch: Partial<DuetSettings>) => {
    try {
      useStore.getState().set({ settings: await window.api.saveSettings({ duet: { ...d, ...patch } }) })
    } catch (e) {
      reportError(e)
    }
  }
  const toggleRepo = (id: string) => {
    const all = d.repoIds.length ? d.repoIds : repos.map((r) => r.id)
    const next = all.includes(id) ? all.filter((x) => x !== id) : [...all, id]
    // Every repo picked is the same as no limit, and stays that way as repos are added.
    void save({ repoIds: next.length === repos.length ? [] : next })
  }
  const termOpen = d.enabled && (showTerm || status?.state === 'waiting' || status?.state === 'stopped')
  return (
    <div className="border-b border-line px-5 py-3.5 last:border-0">
      <div className="flex items-start gap-4">
        <div className="flex-1">
          <div className="flex items-center gap-2">
            Claude Duet
            {d.enabled && status && <span className="rounded bg-raised px-1.5 py-px text-[11px] text-muted">{STATE_LABEL[status.state]}</span>}
          </div>
          <div className="mt-0.5 text-[12px] text-faint">
            Runs a Claude Code session named “{DISPATCHER_NAME}” with Remote Control on, so Claude Duet, claude.ai/code or the Claude app can hand work to your projects, threads and
            workspaces. It connects out with your own Claude sign-in; nothing on this computer listens to the internet. It can only use Choo Choo's tools: no shell, no file edits.
          </div>
        </div>
        <label className="flex shrink-0 items-center gap-2">
          <input type="checkbox" checked={d.enabled} onChange={(e) => void save({ enabled: e.target.checked })} />
        </label>
      </div>
      {d.enabled && (
        <div className="mt-3 space-y-3 pl-0">
          {status?.error && <div className="text-[12px] text-amber-400">{status.error}</div>}
          {status?.url && (
            <div className="flex items-center gap-2 text-[12px]">
              <button className="selectable truncate font-mono text-[11px] text-sky-400 hover:underline" onClick={() => void window.api.openExternal(status.url!)}>
                {status.url}
              </button>
            </div>
          )}
          <div className="text-[12px] text-muted">
            In Claude Duet, ask it to send requests to your Claude Code session named “{DISPATCHER_NAME}”, for example: “Ask my {DISPATCHER_NAME} session to start a workspace in my-app
            that fixes the login redirect.”
          </div>
          <div>
            <div className="text-[12px]">Repos it may use</div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
              {repos.map((r) => (
                <label key={r.id} className="flex items-center gap-1.5 text-[12px] text-muted">
                  <input type="checkbox" checked={!d.repoIds.length || d.repoIds.includes(r.id)} onChange={() => toggleRepo(r.id)} />
                  {r.name}
                </label>
              ))}
              {!repos.length && <span className="text-[12px] text-faint">Add a repository first.</span>}
            </div>
            <div className="mt-0.5 text-[11px] text-faint">A project shows up only when all its repos are picked.</div>
          </div>
          <label className="flex items-start gap-2 text-[12px]">
            <input type="checkbox" className="mt-0.5" checked={d.planFirst} onChange={(e) => void save({ planFirst: e.target.checked })} />
            <span>
              Start new workspaces in plan mode
              <span className="block text-faint">The agent proposes a plan and waits for you before it edits anything.</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-[12px]">
            <input type="checkbox" className="mt-0.5" checked={d.askFirst} onChange={(e) => void save({ askFirst: e.target.checked })} />
            <span>
              Ask me first
              <span className="block text-faint">Choo Choo asks before Claude Duet starts a workspace or sends a message. Reading never asks.</span>
            </span>
          </label>
          <div className="flex gap-2">
            <button className="rounded-md border border-line px-2.5 py-1 text-[12px] hover:bg-hover" onClick={() => setShowTerm(!termOpen)}>
              {termOpen ? 'Hide terminal' : 'Show terminal'}
            </button>
            <button className="rounded-md border border-line px-2.5 py-1 text-[12px] hover:bg-hover" onClick={() => void window.api.duetRestart().catch(reportError)}>
              Restart
            </button>
          </div>
          {termOpen && status && (
            <div className="h-56 overflow-hidden rounded border border-line bg-bg p-1">
              <TerminalView id={status.terminalId} workspaceId="" attach />
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function useDuetStatus() {
  const [status, setStatus] = useState<DuetStatus | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => window.api.onStateChanged(() => setTick((t) => t + 1)), [])
  useEffect(() => {
    let live = true
    void window.api.duetStatus().then((s) => live && setStatus(s))
    return () => {
      live = false
    }
  }, [tick])
  return status
}
