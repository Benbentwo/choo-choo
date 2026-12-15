import { useEffect, useState } from 'react'
import type { Effort } from '@shared/types'
import { DEFAULT_DUET, DISPATCHER_NAME, DUET_MODELS, normalizeDuet, type DuetModel, type DuetSettings, type DuetStatus } from '@shared/duet'
import { modelLabel, reportError, useStore } from '../store'
import { EFFORT_LABEL, EFFORTS } from './Composer'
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
  const details = useStore((s) => s.modelDetails)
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
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  // Repos grouped by GitHub owner; repos not on GitHub go last.
  const groups = new Map<string, typeof repos>()
  for (const r of [...repos].sort((a, b) => a.name.localeCompare(b.name))) {
    const k = r.githubOwner || ''
    groups.set(k, [...(groups.get(k) ?? []), r])
  }
  const owners = [...groups.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b)))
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
            <div className="flex items-center gap-3 text-[12px]">
              Repos it may use
              <select className="rounded border border-line bg-panel px-1.5 py-0.5 text-[12px]" value={d.scope} onChange={(e) => void save({ scope: e.target.value as DuetSettings['scope'] })}>
                <option value="all">All repos</option>
                <option value="picked">Only these…</option>
              </select>
            </div>
            {d.scope === 'picked' && (
              <div className="mt-2 space-y-2">
                {owners.map((o) => {
                  const whole = !!o && d.owners.includes(o)
                  return (
                    <div key={o || '-'}>
                      {o ? (
                        <label className="flex items-center gap-1.5 text-[12px]">
                          <input type="checkbox" checked={whole} onChange={() => void save({ owners: toggle(d.owners, o) })} />
                          {o}
                          <span className="text-faint">· all its repos, new ones too</span>
                        </label>
                      ) : (
                        <div className="text-[12px] text-faint">Not on GitHub</div>
                      )}
                      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 pl-5">
                        {groups.get(o)!.map((r) => (
                          <label key={r.id} className={`flex items-center gap-1.5 text-[12px] ${whole ? 'text-faint' : 'text-muted'}`}>
                            <input type="checkbox" disabled={whole} checked={whole || d.repoIds.includes(r.id)} onChange={() => void save({ repoIds: toggle(d.repoIds, r.id) })} />
                            {r.name}
                          </label>
                        ))}
                      </div>
                    </div>
                  )
                })}
                {!repos.length && <div className="text-[12px] text-faint">Add a repository first.</div>}
                <div className="text-[11px] text-faint">A project shows up only when all its repos are allowed.</div>
              </div>
            )}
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
          <label className="flex items-start gap-2 text-[12px]">
            <input type="checkbox" className="mt-0.5" checked={d.autoMode} onChange={(e) => void save({ autoMode: e.target.checked })} />
            <span>
              Start in auto mode
              <span className="block text-faint">
                Lets “Always allow messages” work in the Claude app, so you don't approve every message Claude Duet sends. Shell, file and web tools stay blocked either way.
              </span>
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            Dispatcher model
            <select
              aria-label="Dispatcher model"
              className="rounded border border-line bg-panel px-1.5 py-0.5 text-[12px]"
              value={d.model}
              onChange={(e) => void save({ model: e.target.value as DuetModel })}
            >
              {DUET_MODELS.map((m) => (
                <option key={m} value={m}>
                  {modelLabel(m, details)}
                </option>
              ))}
            </select>
            Thinking
            <select
              aria-label="Dispatcher thinking"
              className="rounded border border-line bg-panel px-1.5 py-0.5 text-[12px]"
              value={d.effort}
              onChange={(e) => void save({ effort: e.target.value as Effort })}
            >
              {EFFORTS.map((x) => (
                <option key={x} value={x}>
                  {EFFORT_LABEL[x]}
                </option>
              ))}
            </select>
            <span className="text-faint">It only passes requests along, so a light model at low thinking is plenty. Changing these restarts it.</span>
          </div>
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
