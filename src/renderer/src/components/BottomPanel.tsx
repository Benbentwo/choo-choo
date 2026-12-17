import { useEffect, useState } from 'react'
import type { ScriptKind, Scripts, Workspace } from '@shared/types'
import { useStore, reportError } from '../store'
import { IconDown, IconPlay, IconPlus, IconRight, IconStop, IconX } from '../icons'
import { TerminalView } from './TerminalView'
import { keyLabel } from '../keys'

// Terminal tabs per workspace survive switching workspaces (the ptys live in the main process).
const termTabs: Record<string, { id: string; n: number }[]> = {}
const activeTab: Record<string, string> = {}
/** Tells a mounted BottomPanel its tabs changed from outside (Run in terminal). */
const TABS_EVENT = 'choo:terminal-tabs'

const termsOf = (wsId: string) => (termTabs[wsId] ??= [{ id: `${wsId}:term-1`, n: 1 }])

function newTerm(wsId: string) {
  const terms = termsOf(wsId)
  const n = Math.max(0, ...terms.map((t) => t.n)) + 1
  const t = { id: `${wsId}:term-${n}`, n }
  terms.push(t)
  return t
}

/**
 * The terminal a Claude command runs in: the open terminal tab, or the first one. When something is
 * already running there (the person's dev server, or another Claude command), a new tab instead.
 * Shows the panel with that tab selected.
 */
export async function terminalForRun(wsId: string): Promise<string> {
  const terms = termsOf(wsId)
  const cur = terms.find((t) => t.id === activeTab[wsId]) ?? terms[0] ?? newTerm(wsId)
  const id = (await window.api.terminalBusy(cur.id)) ? newTerm(wsId).id : cur.id
  activeTab[wsId] = id
  useStore.getState().set({ bottomOpen: true, rightOpen: true })
  window.dispatchEvent(new Event(TABS_EVENT))
  return id
}

const EXAMPLE = `{
  "scripts": {
    "setup": "npm install",
    "run": "npm run dev -- --port $CONDUCTOR_PORT",
    "archive": ""
  }
}`

function BottomTabBtn(p: {
  id: string
  label: string
  active: boolean
  closable?: boolean
  live?: boolean
  onSelect: () => void
  onClose?: () => void
}) {
  return (
    <div className={`group flex h-9 shrink-0 items-center gap-1 border-b-2 px-2.5 whitespace-nowrap ${p.active ? 'border-fg text-fg' : 'border-transparent text-muted hover:text-fg'}`}>
      <button onClick={p.onSelect}>
        {p.live && <span className="mr-1.5 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-add align-middle" />}
        {p.label}
      </button>
      {p.closable && p.onClose && (
        <button title="Close terminal" className="invisible text-faint group-hover:visible hover:text-fg" onClick={p.onClose}>
          <IconX width={11} height={11} />
        </button>
      )}
    </div>
  )
}

export function BottomPanel({ ws }: { ws: Workspace }) {
  const bottomOpen = useStore((s) => s.bottomOpen)
  const terms = termsOf(ws.id)
  const [, force] = useState(0)
  const [scripts, setScripts] = useState<Scripts>({})
  const [running, setRunning] = useState<Record<string, boolean>>({})
  const cur = activeTab[ws.id] ?? (scripts.setup ? 'setup' : terms[0]?.id ?? 'setup')
  const setCur = (id: string) => {
    activeTab[ws.id] = id
    force((x) => x + 1)
  }

  const refreshRunning = async () => {
    const [setup, run] = await Promise.all([window.api.isScriptRunning(ws.id, 'setup'), window.api.isScriptRunning(ws.id, 'run')])
    setRunning({ [`${ws.id}:setup`]: setup, [`${ws.id}:run`]: run })
  }

  useEffect(() => {
    void window.api.getScripts(ws.id).then(setScripts)
    void refreshRunning()
    const offStart = window.api.onScriptStarted((wsId, kind) => {
      if (wsId !== ws.id) return
      setRunning((r) => ({ ...r, [`${wsId}:${kind}`]: true }))
      setCur(kind)
    })
    const offExit = window.api.onPtyExit((id) => {
      if (id.startsWith(`${ws.id}:`)) setRunning((r) => ({ ...r, [id]: false }))
    })
    const offMenu = window.api.onMenu((a) => {
      if (a === 'run' && useStore.getState().selectedWs === ws.id) void toggleRun()
    })
    const onTabs = () => force((x) => x + 1)
    window.addEventListener(TABS_EVENT, onTabs)
    return () => {
      window.removeEventListener(TABS_EVENT, onTabs)
      offStart()
      offExit()
      offMenu()
    }
  }, [ws.id])

  const runId = `${ws.id}:run`
  const isRunning = !!running[runId]

  async function toggleRun() {
    const kind: ScriptKind = 'run'
    if (await window.api.isScriptRunning(ws.id, kind)) {
      window.api.stopScript(ws.id, kind)
      setRunning((r) => ({ ...r, [`${ws.id}:${kind}`]: false }))
      return
    }
    const sc = await window.api.getScripts(ws.id)
    setScripts(sc)
    useStore.getState().set({ bottomOpen: true })
    if (!sc.run) {
      setCur('run')
      return
    }
    try {
      await window.api.runScript(ws.id, kind)
    } catch (e) {
      reportError(e)
    }
  }

  const addTerm = () => {
    const t = newTerm(ws.id)
    setCur(t.id)
    useStore.getState().set({ bottomOpen: true })
  }
  const closeTerm = (id: string) => {
    window.api.ptyKill(id)
    termTabs[ws.id] = terms.filter((t) => t.id !== id)
    if (cur === id) setCur(termTabs[ws.id][0]?.id ?? 'setup')
    else force((x) => x + 1)
  }

  const selectTab = (id: string) => {
    setCur(id)
    useStore.getState().set({ bottomOpen: true })
  }

  const scriptTab = cur === 'setup' || cur === 'run' ? (cur as ScriptKind) : null
  const termTab = scriptTab ? null : (terms.find((t) => t.id === cur) ?? terms[0])

  return (
    <div className={`flex min-h-0 flex-col border-t border-line ${bottomOpen ? 'flex-[1_1_50%]' : ''}`}>
      <div className="flex h-9 shrink-0 items-center gap-0.5 px-1">
        <button className="shrink-0 rounded p-1 text-muted hover:text-fg" onClick={() => useStore.getState().set({ bottomOpen: !bottomOpen })}>
          {bottomOpen ? <IconDown /> : <IconRight />}
        </button>
        {/* Tabs scroll sideways instead of wrapping when there are many terminals. */}
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
          <BottomTabBtn id="setup" label="Setup" active={cur === 'setup'} live={running[`${ws.id}:setup`]} onSelect={() => selectTab('setup')} />
          <BottomTabBtn id="run" label="Run" active={cur === 'run'} live={isRunning} onSelect={() => selectTab('run')} />
          {terms.map((tt) => (
            <BottomTabBtn
              key={tt.id}
              id={tt.id}
              label={terms.length > 1 ? `Terminal ${tt.n}` : 'Terminal'}
              active={cur === tt.id}
              closable={terms.length > 1}
              onSelect={() => selectTab(tt.id)}
              onClose={() => closeTerm(tt.id)}
            />
          ))}
          <button className="shrink-0 rounded p-1 text-muted hover:text-fg" onClick={addTerm} title="New terminal">
            <IconPlus />
          </button>
        </div>
        <div className="mr-1 flex shrink-0 items-center rounded-md border border-line">
          <button className="flex items-center gap-1.5 px-2 py-0.5 hover:bg-hover" title={keyLabel(isRunning ? 'Stop (⌘R)' : 'Run (⌘R)')} onClick={() => void toggleRun()}>
            {isRunning ? <IconStop width={11} height={11} /> : <IconPlay width={11} height={11} />} {isRunning ? 'Stop' : 'Run'} <span className="text-faint">{keyLabel('⌘R')}</span>
          </button>
          <button
            className="border-l border-line px-1 py-0.5 hover:bg-hover"
            title="Re-run setup"
            onClick={() => void window.api.runScript(ws.id, 'setup').then((ok) => !ok && setCur('setup'))}
          >
            <IconDown />
          </button>
        </div>
      </div>
      {bottomOpen && (
        <div className="min-h-0 flex-1 bg-bg">
          {termTab ? (
            <TerminalView key={termTab.id} id={termTab.id} workspaceId={ws.id} />
          ) : scriptTab && scripts[scriptTab] ? (
            <TerminalView key={`${ws.id}:${scriptTab}`} id={`${ws.id}:${scriptTab}`} workspaceId={ws.id} attach />
          ) : (
            <div className="selectable p-4 text-muted">
              <div className="mb-2">
                No {scriptTab} script yet. Add a <code className="text-fg">choo-choo.json</code> (or <code className="text-fg">conductor.json</code>) to the repo root:
              </div>
              <pre className="rounded-md border border-line bg-panel p-3 font-mono text-[11px] text-fg">{EXAMPLE}</pre>
              <div className="mt-2 text-faint">{keyLabel('Setup runs when a workspace is created. Run starts with ⌘R.')}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
