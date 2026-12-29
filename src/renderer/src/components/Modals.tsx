import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ReviewSettingsSection } from './ReviewSettings'
import { ContinueSettingsSection } from './ContinueWork'
import type { ExtraAgentId, Extras, GithubRepo, ImportPreview, ImportResult, ModelId, OutputStyleInfo, PromptCustom, Settings, Telemetry } from '@shared/types'
import { CUSTOM_OUTPUT_STYLE, DEFAULT_OUTPUT_STYLE, outputStyleLabel } from '@shared/outputStyle'
import { usageHistorySettings } from '@shared/usageHistory'
import { IconFolder, IconLock } from '../icons'
import { useStore, openGroupOrchestrator, addRepository, newWorkspace, refreshState, reportError, modelLabel } from '../store'
import { MODEL_GROUPS, modelInfo } from '@shared/models'
import { EFFORT_LABEL, EFFORTS, PERMISSIONS } from './Composer'
import { RoleModelPickers } from './RoleModels'
import { pickFor, roleModels, type RoleModels } from '@shared/roleModels'
import { findSettingRow, matchCounts, searchSettings, type SettingEntry } from '../settingsSearch'
import { QuickStartModalBody } from './AddProject'
import { ProjectsSettings, RemoveProjectBody } from './ProjectsSettings'
import { AppearanceSettings } from './Appearance'
import { IntegrationsSettings } from './Integrations'
import { McpSettings } from './McpSettings'
import { PluginSettings } from './PluginSettings'
import { AddonSettings } from './AddonSettings'
import { OpenShareModal, ShareModal } from './ShareModals'
import { CommandPalette } from './CommandPalette'
import { UpdatesSettings } from './Updates'
import { UsageGraphs } from './UsageGraphs'
import { ProjectIcon, ProjectIconPicker } from './ProjectIcon'
import { isMac } from '../platform'
import { keyLabel, mod } from '../keys'
import { ALERT_SOUNDS, isTrainSound, type AlertSound } from '@shared/sounds'
import { playSound } from '../sounds'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function Shell({ children, onClose, width = 'w-[560px]', label = 'Dialog' }: { children: React.ReactNode; onClose: () => void; width?: string; label?: string }) {
  const dialogRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
        return
      }
      if (e.key !== 'Tab' || !dialogRef.current) return
      const focusables = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null)
      if (!focusables.length) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey) {
        if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
          e.preventDefault()
          last.focus()
        }
      } else if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', k)
    return () => {
      window.removeEventListener('keydown', k)
      if (prev && prev.isConnected) prev.focus()
    }
  }, [onClose])
  return createPortal(
    <div className="anim-backdrop no-drag fixed inset-0 z-40 flex items-start justify-center bg-black/50 pt-[12vh]" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`anim-pop ${width} max-w-[92vw] rounded-xl border border-line bg-panel shadow-2xl`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body
  )
}

export function Modals() {
  const modal = useStore((s) => s.modal)
  const close = () => useStore.getState().set({ modal: null })
  if (modal === 'settings') return <SettingsModal onClose={close} />
  if (modal === 'palette') return <CommandPalette onClose={close} />
  if (modal === 'create') return <CreateModal onClose={close} />
  if (modal === 'remove-repo') {
    const repo = useStore.getState().repos.find((r) => r.id === useStore.getState().removeRepoId)
    return repo ? (
      <Shell onClose={close} width="w-[480px]">
        <RemoveProjectBody repo={repo} onClose={close} />
      </Shell>
    ) : null
  }
  if (modal === 'conductor') return <ConductorImportModal onClose={close} />
  if (modal === 'quickstart')
    return (
      <Shell onClose={close} width="w-[480px]">
        <QuickStartModalBody onClose={close} />
      </Shell>
    )
  if (modal === 'open-share') return <OpenShareModal onClose={close} />
  if (modal === 'share') return <ShareFor onClose={close} />
  if (modal === 'usage') return <UsageFor onClose={close} />
  if (modal === 'group') return <GroupModal onClose={close} />
  return null
}

/** Create or edit a project group: a name and the repos its orchestrator directs. */
function GroupModal({ onClose }: { onClose: () => void }) {
  const repos = useStore((s) => s.repos)
  const existing = useStore((s) => s.groups.find((g) => g.id === s.editGroup))
  const [name, setName] = useState(existing?.name ?? '')
  const [picked, setPicked] = useState<string[]>(existing?.repoIds ?? [])
  const [look, setLook] = useState<{ icon?: string; color?: string }>({ icon: existing?.icon, color: existing?.color })
  const [models, setModels] = useState<RoleModels>(existing?.models ?? {})
  const [folders, setFolders] = useState<string[]>(existing?.folders ?? [])
  // Git repos found in each folder, and the ones picked that aren't in Choo Choo yet.
  const [found, setFound] = useState<Record<string, string[]>>({})
  const [newPaths, setNewPaths] = useState<string[]>([])
  useEffect(() => {
    for (const f of folders) if (!(f in found)) void window.api.folderRepos(f).then((r) => setFound((x) => ({ ...x, [f]: r })))
  }, [folders, found])
  const repoAt = (path: string) => repos.find((r) => r.path === path)
  const addFolder = (f: string) => {
    if (folders.includes(f)) return
    setFolders((x) => [...x, f])
    // A new folder's repos start picked: the project works in them.
    void window.api.folderRepos(f).then((r) => {
      setFound((x) => ({ ...x, [f]: r }))
      setPicked((p) => [...new Set([...p, ...r.map((path) => repoAt(path)?.id).filter((id): id is string => !!id)])])
      setNewPaths((p) => [...new Set([...p, ...r.filter((path) => !repoAt(path))])])
    })
  }
  const settings = useStore((s) => s.settings)
  const modelDetails = useStore((s) => s.modelDetails)
  const [busy, setBusy] = useState(false)
  const projects = useStore((s) => !!s.settings.experimentalProjects)
  const noun = projects ? 'project' : 'project group'
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])
  const submit = async () => {
    setBusy(true)
    try {
      const added = []
      for (const path of newPaths) added.push((await window.api.addRepo(path)).id)
      const g = await window.api.saveGroup({ id: existing?.id, name, repoIds: [...new Set([...picked, ...added])], ...(projects ? { icon: look.icon ?? '', color: look.color ?? '', models, folders } : {}) })
      await refreshState()
      onClose()
      if (!existing) await openGroupOrchestrator(g.id)
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!existing) return
    try {
      await window.api.deleteGroup(existing.id)
      await refreshState()
      onClose()
    } catch (e) {
      reportError(e)
    }
  }
  return (
    <Shell onClose={onClose} width="w-[460px]">
      <div className="border-b border-line px-5 py-3 font-medium">{existing ? `Edit ${noun}` : `New ${noun}`}</div>
      <div className="max-h-[calc(100vh-15rem)] space-y-4 overflow-y-auto px-5 py-4">
        <div className="text-[12px] text-muted">
          {projects
            ? "A project is one goal across one or more folders and repositories. You talk to its orchestrator chat, which sends each message to the right thread; threads start workspaces in whichever repo the work belongs to."
            : 'A project group gives several repositories one orchestrator and one shared memory. It starts workspaces in whichever repo each piece of work belongs to.'}
        </div>
        <div className="flex items-center gap-2">
          {projects && (
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line">
              <ProjectIcon group={look} size={16} />
            </span>
          )}
          <input
            autoFocus
            className="w-full rounded-md border border-line bg-bg px-2.5 py-1.5 outline-none focus:border-accent"
            placeholder="Name, e.g. Storefront"
          value={name}
          onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && name.trim() && picked.length && void submit()}
          />
        </div>
        {projects && <ProjectIconPicker icon={look.icon} color={look.color} onChange={setLook} />}
        {projects && (
          <div>
            <div className="mb-1.5 text-[12px] text-muted">
              Folders this project works in, git or not. The project chat and threads read them. Ticked git repos inside get their own workspaces; anything else in a folder is
              edited by one agent at a time.
            </div>
            {folders.length > 0 && (
              <div className="mb-1.5 rounded-md border border-line">
                {folders.map((f) => (
                  <div key={f} className="border-b border-line px-3 py-1.5 last:border-0">
                    <div className="flex items-center gap-2">
                      <span className="selectable flex-1 truncate font-mono text-[11px]" title={f}>
                        {f}
                      </span>
                      <button aria-label={`Remove ${f}`} className="rounded px-1.5 text-faint hover:bg-hover hover:text-fg" onClick={() => setFolders(folders.filter((x) => x !== f))}>
                        ×
                      </button>
                    </div>
                    {(found[f] ?? []).map((path) => {
                      const r = repoAt(path)
                      const on = r ? picked.includes(r.id) : newPaths.includes(path)
                      const rel = path === f ? '(this folder)' : path.slice(f.length + 1)
                      return (
                        <label key={path} className="flex cursor-pointer items-center gap-2 py-0.5 pl-3 text-[12px]">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => (r ? toggle(r.id) : setNewPaths(on ? newPaths.filter((p) => p !== path) : [...newPaths, path]))}
                          />
                          <span className="truncate">{rel}</span>
                          <span className="text-[11px] text-faint">git repo</span>
                        </label>
                      )
                    })}
                  </div>
                ))}
              </div>
            )}
            <button
              className="rounded-md border border-line px-2.5 py-1 text-[12px] hover:bg-hover"
              onClick={() =>
                void window.api
                  .pickFolder()
                  .then((f) => f && addFolder(f))
                  .catch(reportError)
              }
            >
              Add folder…
            </button>
            {folders.length > 0 && !picked.length && !newPaths.length && (
              <div className="mt-1 text-[11px] text-faint">A project needs at least one git repo for now. Tick one above, or pick one below.</div>
            )}
          </div>
        )}
        {projects && (
          <div>
            <div className="mb-1.5 text-[12px] text-muted">Models for new chats in this project. Each chat's model menu can still change it.</div>
            <RoleModelPickers
              compact
              gemini={settings.experimentalGeminiOrchestrator === true}
              value={models}
              inherited={{ router: pickFor('router', settings), thread: pickFor('thread', settings), workspace: pickFor('workspace', settings) }}
              inheritLabel="Settings"
              details={modelDetails}
              onChange={setModels}
            />
            {settings.experimentalGeminiOrchestrator !== true && (
              <div className="mt-1 text-[11px] text-faint">
                Project chat and threads run on Claude. To offer Gemini there, turn on Settings › Projects › Gemini project chats and threads (experimental).
              </div>
            )}
          </div>
        )}
        {projects && <div className="-mb-2.5 text-[12px] text-muted">Repositories</div>}
        <div className="max-h-64 overflow-y-auto rounded-md border border-line">
          {repos.length === 0 && (
            <div className="flex items-center gap-2 px-3 py-2 text-faint">
              <span className="flex-1">{projects ? 'No repositories yet. Add a folder above, or a repository here.' : 'Add a repository first.'}</span>
              <button
                className="rounded-md border border-line px-2.5 py-1 text-[12px] text-fg hover:bg-hover"
                onClick={() =>
                  void window.api
                    .pickAndAddRepo()
                    .then(async (r) => {
                      await refreshState()
                      if (r) setPicked((p) => [...p, r.id])
                    })
                    .catch(reportError)
                }
              >
                Add repository…
              </button>
            </div>
          )}
          {repos.map((r) => (
            <label key={r.id} className="flex cursor-pointer items-center gap-2 border-b border-line px-3 py-2 last:border-0 hover:bg-hover">
              <input type="checkbox" checked={picked.includes(r.id)} onChange={() => toggle(r.id)} />
              <span className="flex-1 truncate">{r.name}</span>
              {picked[0] === r.id && <span className="text-[11px] text-faint">runs here</span>}
            </label>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 border-t border-line px-5 py-3">
        {existing && (
          <button className="rounded-md px-2.5 py-1 text-del hover:bg-hover" onClick={() => void remove()}>
            Delete {noun}
          </button>
        )}
        <div className="flex-1" />
        <button className="rounded-md px-2.5 py-1 hover:bg-hover" onClick={onClose}>
          Cancel
        </button>
        <button className="rounded-md bg-fg px-3 py-1 font-medium text-bg disabled:opacity-40" disabled={busy || !name.trim() || !(picked.length || newPaths.length)} onClick={() => void submit()}>
          {existing ? 'Save' : 'Create and open orchestrator'}
        </button>
      </div>
    </Shell>
  )
}

function UsageFor({ onClose }: { onClose: () => void }) {
  const chat = useStore((s) => s.chats.find((c) => c.id === s.usageChat))
  const allChats = useStore((s) => s.chats)
  if (!chat) return null
  // Each chat tab (including a Review) is its own Claude session; switch between them here.
  const siblings = allChats.filter((c) => c.workspaceId === chat.workspaceId)
  return (
    <Shell onClose={onClose} width="w-[780px]">
      <div className="flex items-center gap-2 border-b border-line px-5 py-3">
        <span className="shrink-0 font-medium">Session usage</span>
        <div className="no-scrollbar flex min-w-0 gap-1 overflow-x-auto">
          {siblings.map((c) => (
            <button
              key={c.id}
              onClick={() => useStore.getState().set({ usageChat: c.id })}
              className={`max-w-[200px] shrink-0 truncate rounded px-2 py-0.5 text-[12px] ${c.id === chat.id ? 'bg-hover text-fg' : 'text-muted hover:text-fg'}`}
            >
              {c.title}
            </button>
          ))}
        </div>
      </div>
      <UsageGraphs key={chat.id} chat={chat} />
    </Shell>
  )
}

function ShareFor({ onClose }: { onClose: () => void }) {
  const ws = useStore((s) => s.workspaces.find((w) => w.id === s.selectedWs))
  return ws ? <ShareModal ws={ws} onClose={onClose} /> : null
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-4 border-b border-line px-5 py-3.5 last:border-0">
      <div className="flex-1">
        <div>{label}</div>
        {hint && <div className="mt-0.5 text-[12px] text-faint">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

type SettingsTab = ReturnType<typeof useStore.getState>['settingsTab']

// The section list down the left of Settings, in this order.
const SETTINGS_SECTIONS: { id: SettingsTab; label: string; hint: string }[] = [
  { id: 'general', label: 'General', hint: 'Default model, effort and permissions, notifications, branches and archiving.' },
  { id: 'appearance', label: 'Appearance', hint: 'Theme, accent color, text size, density and fonts.' },
  { id: 'reviews', label: 'Reviews', hint: 'New review requests, when a PR you review changes for you, and how you catch up on it.' },
  { id: 'projects', label: 'Projects', hint: 'Project threads, and your projects and their workspaces.' },
  { id: 'continue', label: 'Continue work', hint: 'What happens when a chat hits your plan\'s usage limit, and what starts when the window resets.' },
  { id: 'usage', label: 'Usage history', hint: 'What the Usage page keeps: plan window readings and a summary of each Claude Code response. Stays on this Mac.' },
  { id: 'agents', label: 'Agents', hint: 'Extra agents and the advisor.' },
  { id: 'prompts', label: 'Prompts', hint: 'Output style and custom instructions for chats, for every project or one.' },
  { id: 'mcp', label: 'MCP', hint: 'MCP servers Claude Code loads for each project.' },
  { id: 'plugins', label: 'Plugins', hint: 'Claude Code plugins, marketplaces and your own skills.' },
  { id: 'addons', label: 'Add-ons', hint: 'Views, orchestrator tools and agent skills from git repos you can read.' },
  { id: 'integrations', label: 'Integrations', hint: 'Sign in to Linear, Notion and other services, and let Claude Duet hand work to Choo Choo.' },
  { id: 'updates', label: 'Updates', hint: 'Choo Choo and Claude Code versions and update checks.' },
  { id: 'telemetry', label: 'Telemetry', hint: 'Export traces and metrics with OpenTelemetry.' },
]

const SECTION_LABELS = Object.fromEntries(SETTINGS_SECTIONS.map((x) => [x.id, x.label])) as Record<SettingsTab, string>

function UsageHistorySettings({ settings, save }: { settings: Settings; save: (patch: Partial<Settings>) => void }) {
  const u = usageHistorySettings(settings.usageHistory)
  const set = (patch: Partial<typeof u>) => save({ usageHistory: { ...u, ...patch } })
  const row = (label: string, hint: string, control: React.ReactNode) => (
    <div className="flex items-start gap-4 border-b border-line px-5 py-3.5 last:border-0">
      <div className="flex-1">
        <div>{label}</div>
        <div className="mt-0.5 text-[12px] text-faint">{hint}</div>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  )
  return (
    <>
      {row(
        'Keep usage history',
        "Saves your plan window readings while Choo Choo is open, and copies a summary of each Claude Code response (time, folder, model, token counts; never the text) before Claude Code's 30-day cleanup deletes its transcripts. Turning it off stops saving; what's saved stays until it ages out.",
        <input type="checkbox" checked={u.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
      )}
      {row(
        'Keep for',
        'Older months are deleted when Choo Choo starts.',
        <select className="rounded-md border border-line bg-bg px-2 py-1 outline-none" value={u.keepMonths} onChange={(e) => set({ keepMonths: Number(e.target.value) })}>
          {[3, 6, 12, 24].map((n) => (
            <option key={n} value={n}>
              {n} months
            </option>
          ))}
        </select>
      )}
    </>
  )
}

function SettingsModal({ onClose }: { onClose: () => void }) {
  const settings = useStore((s) => s.settings)
  const modelDetails = useStore((s) => s.modelDetails)
  const save = async (patch: Partial<Settings>) => {
    useStore.getState().set({ settings: await window.api.saveSettings(patch) })
  }
  const select = 'rounded-md border border-line bg-bg px-2 py-1 outline-none'
  const base = { model: settings.defaultModel, effort: settings.defaultEffort }
  const [tab, setTab] = useState<SettingsTab>(() => useStore.getState().settingsTab)
  useEffect(() => () => useStore.getState().set({ settingsTab: 'general' }), [])
  // What's new "Show me" switches section while Settings is open.
  useEffect(() => {
    const go = (e: Event) => setTab((e as CustomEvent<SettingsTab>).detail)
    window.addEventListener('choo:settings-tab', go)
    return () => window.removeEventListener('choo:settings-tab', go)
  }, [])
  const current = SETTINGS_SECTIONS.find((x) => x.id === tab) ?? SETTINGS_SECTIONS[0]
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(0)
  const [target, setTarget] = useState<SettingEntry | null>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const matches = useMemo(() => searchSettings(query, SECTION_LABELS), [query])
  const counts = useMemo(() => matchCounts(matches), [matches])
  const searching = query.trim() !== ''
  useEffect(() => setPicked(0), [query])
  // ⌘F searches Settings, not a diff or file open behind it.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return
      e.preventDefault()
      e.stopPropagation()
      searchBox.current?.focus()
      searchBox.current?.select()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [])
  // After picking a result, scroll its row into view and flash it. Some sections load their
  // rows a moment after they open, so keep looking for a second.
  useEffect(() => {
    if (!target || searching) return
    let tries = 0
    let frame = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const look = () => {
      const box = body.current
      const row = box ? findSettingRow(box, target.label) : null
      if (row) {
        row.scrollIntoView({ block: 'center' })
        row.classList.remove('settings-flash')
        void row.offsetWidth
        row.classList.add('settings-flash')
        timer = setTimeout(() => row.classList.remove('settings-flash'), 1800)
        setTarget(null)
      } else if (++tries < 60) frame = requestAnimationFrame(look)
      else setTarget(null)
    }
    frame = requestAnimationFrame(look)
    return () => {
      cancelAnimationFrame(frame)
      if (timer) clearTimeout(timer)
    }
  }, [target, tab, searching])
  const open = (entry: SettingEntry) => {
    setTab(entry.section)
    setQuery('')
    setTarget(entry)
    if (body.current) body.current.scrollTop = 0
  }
  const onSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && query) {
      e.stopPropagation()
      setQuery('')
    } else if (e.key === 'ArrowDown' && matches.length) {
      e.preventDefault()
      setPicked((picked + 1) % matches.length)
    } else if (e.key === 'ArrowUp' && matches.length) {
      e.preventDefault()
      setPicked((picked - 1 + matches.length) % matches.length)
    } else if (e.key === 'Enter' && matches[picked]) {
      e.preventDefault()
      open(matches[picked].entry)
    }
  }
  return (
    <Shell onClose={onClose} width="w-[1040px]">
      <div className="flex h-[76vh] max-h-[760px]">
        <nav aria-label="Settings sections" role="tablist" aria-orientation="vertical" className="flex w-52 shrink-0 flex-col gap-0.5 overflow-y-auto rounded-l-xl border-r border-line bg-bg/40 p-2">
          <div className="px-2.5 pt-1.5 pb-2 text-[11px] font-medium tracking-wide text-faint uppercase">Settings</div>
          <div className="relative mb-1.5">
            <svg aria-hidden viewBox="0 0 16 16" className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-faint" fill="none" stroke="currentColor" strokeWidth="1.6">
              <circle cx="7" cy="7" r="4.5" />
              <path d="m10.5 10.5 3 3" strokeLinecap="round" />
            </svg>
            <input
              ref={searchBox}
              type="search"
              aria-label="Search settings"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onSearchKey}
              className="w-full rounded-md border border-line bg-bg py-1 pr-9 pl-7 text-[13px] outline-none placeholder:text-faint focus:border-accent [&::-webkit-search-cancel-button]:hidden"
            />
            <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[11px] text-faint">{keyLabel('⌘F')}</span>
          </div>
          {SETTINGS_SECTIONS.map((t) => {
            const n = counts[t.id] ?? 0
            const active = !searching && tab === t.id
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setQuery('')
                  setTab(t.id)
                }}
                className={`flex items-center rounded-md px-2.5 py-1.5 text-left ${active ? 'bg-raised text-fg' : searching && !n ? 'text-faint/60 hover:text-muted' : 'text-muted hover:bg-raised/50 hover:text-fg'}`}
              >
                <span className="min-w-0 flex-1 truncate">{t.label}</span>
                {searching && n > 0 && <span className="ml-2 rounded-full bg-accent/15 px-1.5 text-[11px] text-accent">{n}</span>}
              </button>
            )
          })}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col">
          {searching ? (
            <>
              <div className="border-b border-line px-5 pt-4 pb-3">
                <div className="text-[15px] font-medium">Search results</div>
                <div className="mt-0.5 text-[12px] text-faint">
                  {matches.length ? `${matches.length} ${matches.length === 1 ? 'setting matches' : 'settings match'} “${query.trim()}”. Enter opens the highlighted one.` : `No settings match “${query.trim()}”.`}
                </div>
              </div>
              <div role="listbox" aria-label="Matching settings" className="min-h-0 flex-1 overflow-y-auto">
                {matches.map((m, i) => (
                  <button
                    key={`${m.entry.section}:${m.entry.label}`}
                    role="option"
                    aria-selected={i === picked}
                    ref={i === picked ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
                    onMouseMove={() => i !== picked && setPicked(i)}
                    onClick={() => open(m.entry)}
                    className={`flex w-full items-start gap-4 border-b border-line px-5 py-3 text-left last:border-0 ${i === picked ? 'bg-hover' : ''}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div>
                        <Marked text={m.entry.label} query={query} />
                      </div>
                      {m.entry.hint && <div className="mt-0.5 text-[12px] text-faint">{m.entry.hint}</div>}
                      {m.entry.needs && <div className="mt-0.5 text-[12px] text-faint italic">{m.entry.needs}</div>}
                    </div>
                    <span className="shrink-0 rounded-md border border-line px-1.5 py-0.5 text-[11px] text-muted">{SECTION_LABELS[m.entry.section]}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
          <div className="border-b border-line px-5 pt-4 pb-3">
            <div className="text-[15px] font-medium">{current.label}</div>
            <div className="mt-0.5 text-[12px] text-faint">{current.hint}</div>
          </div>
          <div ref={body} className="min-h-0 flex-1 overflow-y-auto">
        {tab === 'projects' ? (
          <>
            <Row
              label="Project threads"
              hint="Project groups become projects. You talk to a project's orchestrator chat, which sends each message to the right thread or starts one, and the sidebar lists the project's work by repo and PR. Also turns on Automations: checks that run on a schedule or a GitHub event and open a workspace per finding. On unless you turn it off. Turning it off hides projects and pauses automations; nothing is deleted."
            >
              <input type="checkbox" checked={settings.experimentalProjects !== false} onChange={(e) => void save({ experimentalProjects: e.target.checked })} />
            </Row>
            {settings.experimentalProjects !== false && (
              <Row
                label="Resolve finished threads"
                hint={keyLabel("When every workspace a thread started is merged, closed or archived, and you've read its last reply, the thread resolves on its own: it leaves the sidebar and the Threads panel but is kept under Resolved and in ⌘K. Threads that never started work stay until you resolve them.")}
              >
                <input type="checkbox" checked={settings.autoResolveThreads !== false} onChange={(e) => void save({ autoResolveThreads: e.target.checked })} />
              </Row>
            )}
            {settings.experimentalProjects !== false && (
              <Row
                label="Gemini project chats and threads (experimental)"
                hint="Project chats and threads may run on Gemini as well as Claude, with the same Choo Choo tools: starting and steering workspaces on any model, threads, memory and PR status. Gemini CLI reaches them through a private socket on this computer and can't edit files in these chats. Pick Gemini under Models in projects or from a chat's model menu. Off unless you turn it on."
              >
                <input type="checkbox" checked={settings.experimentalGeminiOrchestrator === true} onChange={(e) => void save({ experimentalGeminiOrchestrator: e.target.checked })} />
              </Row>
            )}
            {settings.experimentalProjects !== false && settings.experimentalGeminiOrchestrator === true && (
              <Row
                label="Project chat permissions"
                hint="What Gemini project chats and threads may run on Antigravity CLI. Read-only: single read-only git and gh commands, nothing else. Auto: Antigravity's auto mode decides which commands run, so a script can change files in your repos. Its edit tools stay blocked either way, but Choo Choo's one-writer lock covers workspaces only, not the project chat, so a change there can collide with a workspace working in the same folder."
              >
                <select
                  className="rounded-md border border-line bg-bg px-2 py-1 outline-none"
                  value={settings.geminiProjectChatPermissions ?? 'read-only'}
                  onChange={(e) => void save({ geminiProjectChatPermissions: e.target.value as 'read-only' | 'auto' })}
                >
                  <option value="read-only">Read-only</option>
                  <option value="auto">Auto</option>
                </select>
              </Row>
            )}
            <Row
              label="In-place workspaces (experimental)"
              hint="Lets a project's new workspaces work in its own checkout instead of a new git worktree, for repos that can't use worktrees. Choose it per project below. In place there's no new branch or setup script, no snapshot before each turn, revert rewinds only the conversation and never resets or cleans files, and archive only closes the chats. Off by default; turning it off sends new workspaces back to worktrees."
            >
              <input type="checkbox" checked={settings.experimentalInPlace === true} onChange={(e) => void save({ experimentalInPlace: e.target.checked })} />
            </Row>
            <ProjectsSettings />
          </>
        ) : tab === 'continue' ? (
          <ContinueSettingsSection />
        ) : tab === 'usage' ? (
          <UsageHistorySettings settings={settings} save={(patch) => void save(patch)} />
        ) : tab === 'appearance' ? (
          <AppearanceSettings />
        ) : tab === 'reviews' ? (
          <ReviewSettingsSection settings={settings} save={(patch) => void save(patch)} />
        ) : tab === 'updates' ? (
          <UpdatesSettings settings={settings} save={(patch) => void save(patch)} />
        ) : tab === 'integrations' ? (
          <IntegrationsSettings />
        ) : tab === 'mcp' ? (
          <McpSettings />
        ) : tab === 'plugins' ? (
          <PluginSettings />
        ) : tab === 'addons' ? (
          <AddonSettings />
        ) : tab === 'prompts' ? (
          <>
            <OutputStyleSetting settings={settings} save={(patch) => void save(patch)} />
            <PromptsSection global={settings.systemPrompt} saveGlobal={(systemPrompt) => void save({ systemPrompt })} />
          </>
        ) : tab === 'telemetry' ? (
          <TelemetrySection t={settings.telemetry} save={(patch) => void save({ telemetry: { ...settings.telemetry, ...patch } })} />
        ) : tab === 'agents' ? (
          <ExtrasSection extras={settings.extras} save={(patch) => void save({ extras: { ...settings.extras, ...patch } })} />
        ) : (
          <>
            <Row label="Default model" hint={modelDetails[settings.defaultModel]?.description ?? modelInfo(settings.defaultModel).description}>
              <select className={select} value={settings.defaultModel} onChange={(e) => void save({ defaultModel: e.target.value as Settings['defaultModel'] })}>
                {MODEL_GROUPS.map((g) => (
                  <optgroup key={g.provider} label={g.label}>
                    {g.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {modelLabel(m.id, modelDetails)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </Row>
            <Row label="Default effort">
              <select className={select} value={settings.defaultEffort} onChange={(e) => void save({ defaultEffort: e.target.value as Settings['defaultEffort'] })}>
                {EFFORTS.map((e) => (
                  <option key={e} value={e}>
                    {EFFORT_LABEL[e]}
                  </option>
                ))}
              </select>
            </Row>
            {settings.experimentalProjects && (
              <>
                <div className="border-b border-line px-5 pt-3.5 pb-1 text-[12px] text-faint">
                  Models in projects. New project chats, threads and workspaces start on these; change one project's under Edit project, or one chat from its model menu.
                </div>
                <RoleModelPickers
                  gemini={settings.experimentalGeminiOrchestrator === true}
                  value={roleModels(settings)}
                  inherited={{ router: base, thread: base, workspace: base }}
                  inheritLabel="Default"
                  details={modelDetails}
                  onChange={(roleModels) => void save({ roleModels })}
                />
              </>
            )}
            <Row label="Default permissions" hint="Full access runs agents unattended, like Conductor. Auto lets Claude Code's classifier approve safe tool calls and block risky ones. The others ask before tools that change things.">
              <select className={select} value={settings.defaultPermission} onChange={(e) => void save({ defaultPermission: e.target.value as Settings['defaultPermission'] })}>
                {PERMISSIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Row>
            <Row label="Messages sent while Claude works" hint="Steer gives Claude your message at its next step, so it can change course mid-task. Queue holds it until Claude finishes, then sends it as the next message.">
              <select className={select} value={settings.whileRunning ?? 'steer'} onChange={(e) => void save({ whileRunning: e.target.value as 'steer' | 'queue' })}>
                <option value="steer">Steer (send now)</option>
                <option value="queue">Queue (send after)</option>
              </select>
            </Row>
            <Row label="Suggested next prompts" hint="After each reply, Claude Code guesses what you'll ask next and shows it greyed out in the message box. Press Tab to use it. It reuses the reply's cached context, so it costs next to nothing.">
              <input type="checkbox" checked={settings.promptSuggestions !== false} onChange={(e) => void save({ promptSuggestions: e.target.checked })} />
            </Row>
            <Row label="Spend cap per message" hint="Claude chats stop a message's run once it has cost this many dollars. Change it per chat in the model menu. Empty means no cap.">
              <input
                type="number"
                min={0}
                className={`${select} w-24`}
                defaultValue={settings.defaultBudgetUsd || ''}
                placeholder="none"
                onBlur={(e) => void save({ defaultBudgetUsd: Number(e.target.value) || 0 })}
              />
            </Row>
            <Row label="Branch prefix" hint="New workspaces branch as prefix/name. Empty uses your GitHub username.">
              <input className={`${select} w-44`} defaultValue={settings.branchPrefix} placeholder="auto" onBlur={(e) => void save({ branchPrefix: e.target.value })} />
            </Row>
            <Row label="Claude Code" hint="Which Claude Code runs your agents. Newest picks your installed claude when it's newer than the bundled one, so new models work right away. Your installed copy uses its own updates and settings. Falls back to the bundled one if it isn't found. Versions are under Updates.">
              <select className={select} value={settings.claudeBinary} onChange={(e) => void save({ claudeBinary: e.target.value as Settings['claudeBinary'] })}>
                <option value="newest">Newest (bundled or installed)</option>
                <option value="bundled">Bundled with the app</option>
                <option value="installed">My installed claude</option>
              </select>
            </Row>
            <Row label="Anthropic API key" hint="Optional. Without one, agents use your own Claude login: run claude in Terminal and type /login to sign in.">
              <input type="password" className={`${select} w-44`} defaultValue={settings.anthropicApiKey} placeholder="sk-ant-…" onBlur={(e) => void save({ anthropicApiKey: e.target.value })} />
            </Row>
            <Row label="Gemini API key" hint="Optional. Without one, Gemini and Neon use your Gemini CLI login: run gemini in Terminal to sign in.">
              <input type="password" className={`${select} w-44`} defaultValue={settings.geminiApiKey ?? ''} placeholder="AIza…" onBlur={(e) => void save({ geminiApiKey: e.target.value })} />
            </Row>
            <Row label="OpenAI API key" hint="Optional. Without one, Codex and Astra use your Codex CLI login: run codex login in Terminal to sign in.">
              <input type="password" className={`${select} w-44`} defaultValue={settings.openaiApiKey ?? ''} placeholder="sk-…" onBlur={(e) => void save({ openaiApiKey: e.target.value })} />
            </Row>
            <Row label="Notifications" hint="Notify when an agent finishes while the app is in the background.">
              <input type="checkbox" checked={settings.notifications} onChange={(e) => void save({ notifications: e.target.checked })} />
            </Row>
            <SoundRow label="Sound when done" hint="Plays when an agent finishes, unless you're looking at its workspace. Train sounds play even with notifications off." value={settings.soundDone} onChange={(soundDone) => void save({ soundDone })} />
            <SoundRow label="Sound when it needs you" hint="Plays when an agent asks a question or wants permission, unless you're looking at its workspace." value={settings.soundAsk} onChange={(soundAsk) => void save({ soundAsk })} />
            <Row label="Orchestrator updates" hint="When a workspace the orchestrator started finishes, wake the orchestrator so it checks the work and reports back.">
              <input type="checkbox" checked={settings.orchestratorAutoUpdates} onChange={(e) => void save({ orchestratorAutoUpdates: e.target.checked })} />
            </Row>
            <Row
              label="Save usage in project threads"
              hint="Uses less of your plan in project threads and orchestrators: workspaces hand back a short report instead of their whole transcript, a thread gets one update when its workspaces finish, and project memory is sent only when it changes. Models for project chats, threads and workspaces are set below."
            >
              <input type="checkbox" checked={settings.usageSavings !== false} onChange={(e) => void save({ usageSavings: e.target.checked })} />
            </Row>
            <Row label="GitHub link previews" hint="GitHub links in chat show as short pills like repo#12 with a state dot. Hover any GitHub link for a card with its title, state, checks and reviews. Uses your gh sign-in.">
              <input type="checkbox" checked={settings.githubLinkPreviews !== false} onChange={(e) => void save({ githubLinkPreviews: e.target.checked })} />
            </Row>
            <Row label="Auto save" hint="When you edit a file in its tab, save a moment after you stop typing. Off: edits save on ⌘S, Done, or leaving the tab.">
              <input type="checkbox" checked={settings.autoSave !== false} onChange={(e) => void save({ autoSave: e.target.checked })} />
            </Row>
            <Row label="Comment bubble" hint={keyLabel('Show the 💬 Comment and ❓ Ask buttons at the bottom right. Comment (or ⌘⇧K): click anything in the app to ask for a change; it opens a workspace on choo-choo or a GitHub issue. Ask: ask how something works, or point at it first.')}>
              <input type="checkbox" checked={settings.commentBubble !== false} onChange={(e) => void save({ commentBubble: e.target.checked })} />
            </Row>
            <Row label="Pick up where you left off" hint="Home lists your most recent project threads and workspaces, with their last message and PR.">
              <input type="checkbox" checked={settings.homeRecent !== false} onChange={(e) => void save({ homeRecent: e.target.checked })} />
            </Row>
            <Row label="Slack and Notion mentions on Home" hint="Home also lists Slack threads and Notion pages that mention you, each with Start workspace. A short Haiku run looks with the Slack and Notion tools Claude Code already has, read only, at most every 15 minutes while Home is open.">
              <input type="checkbox" checked={!!settings.homeMentions} onChange={(e) => void save({ homeMentions: e.target.checked })} />
            </Row>
            <Row label="Workspaces folder" hint="Where new workspaces are created. Empty uses ~/choo-choo/workspaces.">
              <input className={`${select} w-44`} defaultValue={settings.workspacesRoot ?? ''} placeholder="~/choo-choo/workspaces" onBlur={(e) => void save({ workspacesRoot: e.target.value })} />
            </Row>
            {isMac() && (
              <Row label="Import from Conductor" hint="Bring over your projects, open workspaces, chats and settings. Conductor's own data is only read, never changed.">
                <button className="rounded-md border border-line px-2.5 py-1 hover:bg-hover" onClick={() => useStore.getState().set({ modal: 'conductor' })}>
                  Import…
                </button>
              </Row>
            )}
            <Row
              label="Delete archived workspaces after"
              hint={
                settings.archiveDeleteBranches
                  ? 'Archived worktrees, with their uncommitted files, are kept in ~/choo-choo/archive until then. Branches that are merged or pushed are then deleted too.'
                  : 'Archived worktrees, with their uncommitted files, are kept in ~/choo-choo/archive until then. The branch and chat history are kept, so you can still restore.'
              }
            >
              <select className={select} value={settings.archiveRetentionDays} onChange={(e) => void save({ archiveRetentionDays: Number(e.target.value) })}>
                {RETENTION.map(([d, label]) => (
                  <option key={d} value={d}>
                    {label}
                  </option>
                ))}
              </select>
            </Row>
            <Row
              label="Also delete their branches"
              hint="When an archived workspace is deleted after the period above, or you delete a workspace, delete its local branch too and remove it from the Archived list, so its name can be reused. Only branches that are merged, or pushed with nothing unpushed, are deleted; others are kept."
            >
              <input type="checkbox" checked={!!settings.archiveDeleteBranches} onChange={(e) => void save({ archiveDeleteBranches: e.target.checked })} />
            </Row>
          </>
        )}
          </div>
            </>
          )}
        </div>
      </div>
    </Shell>
  )
}

/** Draws text with the words of a search query marked. */
function Marked({ text, query }: { text: string; query: string }) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return <>{text}</>
  const lower = text.toLowerCase()
  const hit = new Array<boolean>(text.length).fill(false)
  for (const w of words) for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + w.length)) hit.fill(true, i, i + w.length)
  const parts: React.ReactNode[] = []
  for (let i = 0; i < text.length; ) {
    let j = i
    while (j < text.length && hit[j] === hit[i]) j++
    parts.push(hit[i] ? <mark key={i} className="rounded-sm bg-accent/25 text-fg">{text.slice(i, j)}</mark> : text.slice(i, j))
    i = j
  }
  return <>{parts}</>
}

const EMPTY_PROMPT: PromptCustom = { mode: 'append', text: '' }

/** One prompt editor: append to or replace Claude Code's system prompt. */
function PromptEditor({ value, save, scope }: { value?: PromptCustom; save: (p: PromptCustom) => void; scope: 'global' | 'repo' }) {
  const [draft, setDraft] = useState<PromptCustom>(value ?? EMPTY_PROMPT)
  const field = 'rounded-md border border-line bg-bg px-2 py-1 outline-none'
  const commit = (p: PromptCustom) => {
    setDraft(p)
    save(p)
  }
  return (
    <div className="px-5 py-3.5">
      <div className="mb-2 flex items-center gap-3">
        <select className={field} value={draft.mode} onChange={(e) => commit({ ...draft, mode: e.target.value as PromptCustom['mode'] })}>
          <option value="append">Add to Claude Code's prompt</option>
          <option value="replace">Replace Claude Code's prompt</option>
        </select>
        <span className="text-[12px] text-faint">
          {draft.mode === 'append'
            ? scope === 'global'
              ? 'Keeps Claude Code\'s tools guidance and safety rules.'
              : 'Added after your global instructions.'
            : scope === 'global'
              ? 'Sends only your text. A repo prompt is added after it.'
              : 'Sends only this text in this repo, ignoring the global one.'}
        </span>
      </div>
      {draft.mode === 'replace' && (
        <div className="mb-2 rounded-md border border-line bg-raised px-3 py-2 text-[12px] text-muted">
          Replacing drops Claude Code's guidance on tools, git and safety, so the agent only knows what you write here. CLAUDE.md files, skills and subagents still load.
        </div>
      )}
      <textarea
        className={`${field} h-40 w-full resize-y font-mono text-[12px] leading-relaxed`}
        value={draft.text}
        placeholder={draft.mode === 'append' ? 'e.g. Write tests with vitest. Keep commits small and explain why in the message.' : 'You are a coding agent working in a git worktree…'}
        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        onBlur={() => save(draft)}
      />
    </div>
  )
}

/** Settings > Prompts: the output style chats use unless they pick their own, with a custom prompt option. */
function OutputStyleSetting({ settings, save }: { settings: Settings; save: (patch: Partial<Settings>) => void }) {
  const [styles, setStyles] = useState<OutputStyleInfo[] | null>(null)
  const [custom, setCustom] = useState(settings.outputStyleCustom ?? '')
  useEffect(() => {
    void window.api.listOutputStyles().then(setStyles, () => setStyles([]))
  }, [])
  const value = settings.outputStyle ?? ''
  const names = styles?.map((s) => s.name) ?? []
  // A style saved earlier that Claude Code no longer lists stays selectable, so the menu shows the truth.
  const extra = value && value !== DEFAULT_OUTPUT_STYLE && value !== CUSTOM_OUTPUT_STYLE && styles && !names.includes(value) ? [value] : []
  const hint = styles?.find((s) => s.name === value)?.description
  return (
    <>
      <Row
        label="Output style"
        hint={
          hint ||
          "How Claude writes its replies in chats: Claude Code's built-in styles, ones from your plugins and ~/.claude/output-styles, or your own prompt. A chat can pick a different one in its model menu. Chats that haven't picked their own use it from their next message."
        }
      >
        <select className="rounded-md border border-line bg-bg px-2 py-1 outline-none" value={value} onChange={(e) => save({ outputStyle: e.target.value })}>
          <option value="">{outputStyleLabel(undefined)}</option>
          <option value={DEFAULT_OUTPUT_STYLE}>{outputStyleLabel(DEFAULT_OUTPUT_STYLE)}</option>
          {[...names, ...extra].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
          <option value={CUSTOM_OUTPUT_STYLE}>{outputStyleLabel(CUSTOM_OUTPUT_STYLE)}</option>
        </select>
      </Row>
      {value === CUSTOM_OUTPUT_STYLE && (
        <div className="border-b border-line px-5 py-3.5">
          <div>Custom output style</div>
          <div className="mt-0.5 mb-2 text-[12px] text-faint">Added to the end of the system prompt, on top of Claude Code's default style. Your instructions above still apply.</div>
          <textarea
            className="h-32 w-full resize-y rounded-md border border-line bg-bg px-2 py-1 font-mono text-[12px] leading-relaxed outline-none"
            value={custom}
            placeholder="e.g. Answer in short paragraphs. Lead with the result, then the reasoning. Use tables only for comparisons."
            onChange={(e) => setCustom(e.target.value)}
            onBlur={() => save({ outputStyleCustom: custom })}
          />
        </div>
      )}
    </>
  )
}

function PromptsSection({ global, saveGlobal }: { global?: PromptCustom; saveGlobal: (p: PromptCustom) => void }) {
  const repos = useStore((s) => s.repos)
  const [repoId, setRepoId] = useState(() => {
    const s = useStore.getState()
    return s.workspaces.find((w) => w.id === s.selectedWs)?.repoId ?? repos[0]?.id ?? ''
  })
  const repo = repos.find((r) => r.id === repoId)
  const saveRepo = (p: PromptCustom) => {
    if (!repo) return
    const systemPrompt = p.text.trim() ? p : undefined
    void window.api.setRepoPrompt(repo.id, systemPrompt).then(() =>
      useStore.getState().set({ repos: useStore.getState().repos.map((r) => (r.id === repo.id ? { ...r, systemPrompt } : r)) })
    )
  }
  return (
    <>
      <div className="border-b border-line px-5 py-2.5 text-[12px] text-faint">
        Instructions for Claude agents. Changes apply to new chats; a chat keeps the prompt it started with. For instructions you want in git, use the repo's CLAUDE.md instead.
      </div>
      <div className="px-5 pt-3.5 font-medium">All repos</div>
      <PromptEditor value={global} save={saveGlobal} scope="global" />
      <div className="flex items-center gap-3 border-t border-line px-5 pt-3.5">
        <div className="font-medium">This repo</div>
        {repos.length > 0 && (
          <select className="ml-auto rounded-md border border-line bg-bg px-2 py-1 outline-none" value={repoId} onChange={(e) => setRepoId(e.target.value)}>
            {repos.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {repo ? <PromptEditor key={repo.id} value={repo.systemPrompt} save={saveRepo} scope="repo" /> : <div className="px-5 py-3.5 text-faint">Add a repository first.</div>}
    </>
  )
}

function TelemetrySection({ t, save }: { t: Telemetry; save: (patch: Partial<Telemetry>) => void }) {
  const input = 'w-56 rounded-md border border-line bg-bg px-2 py-1 outline-none'
  const check = (k: 'metrics' | 'logs' | 'traces' | 'logPrompts' | 'logToolDetails' | 'logToolContent') => (
    <input type="checkbox" checked={t[k]} onChange={(e) => save({ [k]: e.target.checked })} />
  )
  return (
    <>
      <div className="border-b border-line px-5 py-2.5 text-[12px] text-faint">
        Send OpenTelemetry metrics, events and traces from Claude agents to any OTLP collector, such as Honeycomb, Datadog, Grafana or a local collector. Each export is tagged with choo.repo, choo.workspace and choo.branch, plus choo.project and choo.thread for project work. Applies from the next message you send.
      </div>
      <Row label="Export telemetry" hint="Off by default. Export errors never stop the agent.">
        <input type="checkbox" checked={t.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
      </Row>
      {t.enabled && (
        <>
          <Row label="Endpoint" hint="OTLP base URL. HTTP usually listens on port 4318, gRPC on 4317.">
            <input key={`e${t.endpoint}`} className={input} defaultValue={t.endpoint} placeholder="http://localhost:4318" onBlur={(e) => save({ endpoint: e.target.value.trim() })} />
          </Row>
          <Row label="Protocol">
            <select className="rounded-md border border-line bg-bg px-2 py-1 outline-none" value={t.protocol} onChange={(e) => save({ protocol: e.target.value as Telemetry['protocol'] })}>
              <option value="http/protobuf">HTTP (protobuf)</option>
              <option value="http/json">HTTP (JSON)</option>
              <option value="grpc">gRPC</option>
            </select>
          </Row>
          <Row label="Headers" hint="Sent with every export, for auth. Comma-separated key=value pairs.">
            <input key={`h${t.headers}`} type="password" className={input} defaultValue={t.headers} placeholder="Authorization=Bearer …" onBlur={(e) => save({ headers: e.target.value })} />
          </Row>
          <Row label="Service name" hint="Reported as service.name.">
            <input key={`s${t.serviceName}`} className={input} defaultValue={t.serviceName} placeholder="choo-choo" onBlur={(e) => save({ serviceName: e.target.value })} />
          </Row>
          <Row label="Resource attributes" hint="Extra tags on everything exported, e.g. team=platform,env=dev.">
            <input key={`r${t.resourceAttributes}`} className={input} defaultValue={t.resourceAttributes} placeholder="key=value,key2=value2" onBlur={(e) => save({ resourceAttributes: e.target.value })} />
          </Row>
          <Row label="Metrics" hint="Counters for tokens, cost, sessions, lines changed and tool decisions.">
            {check('metrics')}
          </Row>
          <Row label="Log events" hint="A record for each prompt, API request, API error and tool result.">
            {check('logs')}
          </Row>
          <Row label="Traces" hint="Spans for each turn, model request and tool call, with subagents nested under their parent. Beta in Claude Code.">
            {check('traces')}
          </Row>
          <div className="border-b border-line px-5 py-2.5 text-[12px] text-faint">Content. By default only structure is exported, never what the agent reads or writes. Turn these on only if your backend may store your code.</div>
          <Row label="Include prompts" hint="Your message text on prompt events and turn spans.">
            {check('logPrompts')}
          </Row>
          <Row label="Include tool inputs" hint="File paths, shell commands and search patterns on tool events.">
            {check('logToolDetails')}
          </Row>
          {t.traces && (
            <Row label="Include tool output" hint="File contents, command output and web results on tool spans, up to 60 KB each.">
              {check('logToolContent')}
            </Row>
          )}
        </>
      )}
    </>
  )
}

const EXTRA_AGENTS: { id: ExtraAgentId; label: string; hint: string }[] = [
  { id: 'scout', label: 'Scout', hint: 'Fast read-only explorer on Haiku. Used for research in plan mode, or ask for it with @scout.' },
  { id: 'reviewer', label: 'Reviewer', hint: 'Bug-hunting reviewer on Opus. Powers the Review tab with stricter rules, or ask for it with @reviewer.' },
  { id: 'securityReviewer', label: 'Security reviewer', hint: 'Adds a Security review button to the Review tab, or ask for it with @security-reviewer.' },
  { id: 'quickWorker', label: 'Quick worker', hint: 'Low-cost Haiku worker for mechanical edits. Type /quick followed by the task.' }
]

function ExtrasSection({ extras, save }: { extras: Extras; save: (patch: Partial<Extras>) => void }) {
  const select = 'rounded-md border border-line bg-bg px-2 py-1 outline-none'
  return (
    <>
      <div className="border-b border-line px-5 py-2.5 text-[12px] text-faint">Extra agents adapted from oh-my-pi. Subagents work in Claude chats; the advisor works in every chat.</div>
      {EXTRA_AGENTS.map((a) => (
        <div key={a.id}>
          <Row label={a.label} hint={a.hint}>
            <input type="checkbox" checked={extras.agents[a.id]} onChange={(e) => save({ agents: { ...extras.agents, [a.id]: e.target.checked } })} />
          </Row>
          {a.id === 'reviewer' && extras.agents.reviewer && (
            <Row label="Review before opening a PR" hint="Create PR has the reviewer check the changes first, and stops if it finds a serious bug.">
              <input type="checkbox" checked={extras.reviewBeforePr} onChange={(e) => save({ reviewBeforePr: e.target.checked })} />
            </Row>
          )}
        </div>
      ))}
      <Row label="Advisor" hint="A second model reviews each finished turn and points out bugs, drift from your ask, or unverified claims. On for every chat; switch it off per chat in the composer. Costs one extra model call per turn.">
        <input type="checkbox" checked={extras.advisor} onChange={(e) => save({ advisor: e.target.checked })} />
      </Row>
      {extras.advisor && (
        <>
          <Row label="Advisor model">
            <select className={select} value={extras.advisorModel} onChange={(e) => save({ advisorModel: e.target.value as Extras['advisorModel'] })}>
              <option value="fable">Fable</option>
              <option value="opus">Opus</option>
              <option value="sonnet">Sonnet</option>
              <option value="haiku">Haiku</option>
            </select>
          </Row>
          <Row label="Send blockers automatically" hint="Pass blocker notes to the agent without waiting for you to click Send to agent. At most once per message you send.">
            <input type="checkbox" checked={extras.advisorSteer} onChange={(e) => save({ advisorSteer: e.target.checked })} />
          </Row>
        </>
      )}
      <Row
        label="Claude Code advisor"
        hint="Claude Code's own advisor tool. In Claude chats, Claude consults a stronger model mid-task when it decides to (before picking an approach, when stuck, before saying it's done). Different from the advisor above, which reviews after each turn. Needs a Claude sign-in or Anthropic API key and a main model the advisor can advise; counts toward your usage."
      >
        <select className={select} value={extras.claudeAdvisor} onChange={(e) => save({ claudeAdvisor: e.target.value as Extras['claudeAdvisor'] })}>
          <option value="inherit">Use my Claude Code setting</option>
          <option value="off">Off</option>
          <option value="fable">Fable</option>
          <option value="opus">Opus</option>
          <option value="sonnet">Sonnet</option>
        </select>
      </Row>
    </>
  )
}

const LOCATION_KEY = 'clone-location'
const DEFAULT_LOCATION = '~/choo-choo/repos'

export const RETENTION: [number, string][] = [
  [1, '1 day'],
  [7, '7 days'],
  [14, '14 days'],
  [30, '30 days'],
  [90, '90 days'],
  [0, 'Never']
]

const REPO_CACHE_KEY = 'choo.githubRepos'

/** The GitHub repo list from the last time the Create dialog loaded it, so reopening it is instant. */
function readRepoCache(): GithubRepo[] | null {
  try {
    const raw = localStorage.getItem(REPO_CACHE_KEY)
    return raw ? (JSON.parse(raw) as GithubRepo[]) : null
  } catch {
    return null
  }
}

function writeRepoCache(list: GithubRepo[]) {
  try {
    localStorage.setItem(REPO_CACHE_KEY, JSON.stringify(list))
  } catch {
    // Storage full or unavailable: the list just loads from GitHub next time.
  }
}

function CreateModal({ onClose }: { onClose: () => void }) {
  const [url, setUrl] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [location, setLocation] = useState(() => {
    try {
      return localStorage.getItem(LOCATION_KEY) || DEFAULT_LOCATION
    } catch {
      return DEFAULT_LOCATION
    }
  })
  const [busy, setBusy] = useState(false)
  const [repos, setRepos] = useState<GithubRepo[] | null>(readRepoCache)
  const [ghError, setGhError] = useState<string | null>(null)

  // Show the cached list at once, then refresh it from GitHub in the background.
  useEffect(() => {
    window.api.listGithubRepos().then(
      (list) => {
        setRepos(list)
        writeRepoCache(list)
      },
      (e) => setGhError(String(e?.message ?? e))
    )
  }, [])

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (repos ?? []).filter((r) => !t || r.nameWithOwner.toLowerCase().includes(t) || r.description?.toLowerCase().includes(t)).slice(0, 100)
  }, [repos, q])

  const target = url.trim() || picked
  const clone = async () => {
    if (!target || busy) return
    setBusy(true)
    try {
      localStorage.setItem(LOCATION_KEY, location)
    } catch {
      /* storage unavailable */
    }
    try {
      const repo = await window.api.cloneRepo(target, location)
      await refreshState()
      onClose()
      newWorkspace(repo.id)
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }

  const field = 'w-full rounded-md border border-line bg-bg px-3 py-2 outline-none focus:border-faint'
  return (
    <Shell onClose={onClose} width="w-[520px]">
      <div
        className="p-5"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (mod(e) || e.target === e.currentTarget.querySelector('input'))) {
            e.preventDefault()
            void clone()
          }
        }}
      >
        <div className="mb-4 text-lg font-semibold">Clone GitHub repo</div>
        <div className="mb-1.5 text-[12px] text-muted">Repository URL</div>
        <input autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/user/repo.git" className={`${field} mb-4`} />

        <div className="mb-1.5 text-[12px] text-muted">Your repos</div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search repositories…" className={`${field} mb-2`} />
        <div className="mb-4 h-56 overflow-y-auto rounded-md border border-line">
          {repos === null && !ghError && <div className="px-3 py-3 text-[12px] text-faint">Loading your repositories…</div>}
          {ghError && !repos && <div className="px-3 py-3 text-[12px] text-faint">Couldn't list GitHub repositories. Run <code>gh auth login</code>, or paste a URL above.</div>}
          {repos && shown.length === 0 && <div className="px-3 py-3 text-[12px] text-faint">No matching repositories.</div>}
          {shown.map((r) => {
            const [owner, name] = r.nameWithOwner.split('/')
            const on = picked === r.nameWithOwner && !url.trim()
            return (
              <button
                key={r.nameWithOwner}
                onClick={() => {
                  setPicked(r.nameWithOwner)
                  setUrl('')
                }}
                onDoubleClick={() => void clone()}
                className={`flex w-full items-center gap-3 border-b border-line px-3 py-2 text-left last:border-b-0 ${on ? 'bg-raised' : 'hover:bg-hover'}`}
              >
                <img src={`https://avatars.githubusercontent.com/${owner}?s=64`} alt="" className="h-7 w-7 shrink-0 rounded-md bg-raised" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate">
                    {owner}/{name}
                    {r.private && <IconLock width={12} height={12} className="shrink-0 text-faint" />}
                  </div>
                  {r.description && <div className="truncate text-[12px] text-faint">{r.description}</div>}
                </div>
              </button>
            )
          })}
        </div>

        <div className="mb-1.5 text-[12px] text-muted">Location</div>
        <div className="mb-5 flex gap-2">
          <input value={location} onChange={(e) => setLocation(e.target.value)} className={`${field} flex-1`} />
          <button
            className="rounded-md border border-line px-3 hover:bg-hover"
            onClick={() => void window.api.pickFolder().then((p) => p && setLocation(p))}
          >
            Browse
          </button>
        </div>

        <div className="flex items-center justify-between">
          <button
            className="flex items-center gap-1.5 text-[12px] text-muted hover:text-fg"
            onClick={() => {
              onClose()
              void addRepository()
            }}
          >
            <IconFolder width={13} height={13} /> Open a local folder instead
          </button>
          <button disabled={!target || busy} onClick={() => void clone()} className="flex items-center gap-2 rounded-md bg-fg px-4 py-2 font-medium text-bg disabled:opacity-40">
            {busy ? `Cloning ${target}…` : 'Clone repo'} <span className="text-[11px] opacity-60">{keyLabel('⌘↵')}</span>
          </button>
        </div>
      </div>
    </Shell>
  )
}

function ConductorImportModal({ onClose }: { onClose: () => void }) {
  const settings = useStore((s) => s.settings)
  const modelDetails = useStore((s) => s.modelDetails)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [useRoot, setUseRoot] = useState(true)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<ImportResult | null>(null)

  useEffect(() => {
    window.api.previewConductorImport().then(setPreview, reportError)
  }, [])

  const run = async () => {
    setBusy(true)
    try {
      setDone(await window.api.importFromConductor({ useWorkspacesRoot: useRoot }))
      await refreshState()
      useStore.getState().set({ settings: (await window.api.getState()).settings })
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }

  const tag = (s: string) =>
    s === 'already' ? <span className="text-faint">already added</span> : s === 'missing' ? <span className="text-del">folder missing</span> : <span className="text-add">new</span>
  const newRepos = preview?.repos.filter((r) => r.status === 'new').length ?? 0
  const newWs = preview?.workspaces.filter((w) => w.status === 'new') ?? []
  const nothing = preview && newRepos === 0 && newWs.length === 0

  return (
    <Shell onClose={onClose} width="w-[620px]">
      <div className="border-b border-line px-5 py-3 font-medium">Import from Conductor</div>
      <div className="max-h-[60vh] overflow-y-auto p-5">
        {!preview && <div className="text-muted">Reading Conductor's data…</div>}
        {preview && !preview.found && <div className="text-muted">Conductor's data wasn't found on this Mac.</div>}
        {done && (
          <div className="mb-4 rounded-md border border-line bg-raised px-3 py-2">
            Imported {done.repos} projects, {done.workspaces} workspaces and {done.chats} chats ({done.messages} messages).
          </div>
        )}
        {preview?.found && !done && (
          <>
            <div className="mb-1 text-[12px] font-medium text-faint">Projects</div>
            {preview.repos.map((r) => (
              <div key={r.path} className="flex items-center gap-3 py-1">
                <span className="w-44 shrink-0 truncate">{r.name}</span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-faint" title={r.path}>
                  {r.path.replace(/^\/Users\/[^/]+/, '~')}
                  {r.hasScripts && ' · scripts'}
                </span>
                <span className="shrink-0 text-[12px]">{tag(r.status)}</span>
              </div>
            ))}
            <div className="mt-4 mb-1 text-[12px] font-medium text-faint">Open workspaces</div>
            {preview.workspaces.length === 0 && <div className="text-[12px] text-faint">None</div>}
            {preview.workspaces.map((w) => (
              <div key={w.path} className="flex items-center gap-3 py-1">
                <span className="w-44 shrink-0 truncate">{w.name}</span>
                <span className="min-w-0 flex-1 truncate text-[12px] text-faint">
                  {w.repo} · {w.branch} · {w.chats} {w.chats === 1 ? 'chat' : 'chats'}
                </span>
                <span className="shrink-0 text-[12px]">{tag(w.status)}</span>
              </div>
            ))}
            {preview.archivedSkipped > 0 && <div className="mt-1 text-[12px] text-faint">{preview.archivedSkipped} archived workspaces are skipped.</div>}
            {preview.settings.length > 0 && (
              <>
                <div className="mt-4 mb-1 text-[12px] font-medium text-faint">Settings</div>
                {preview.settings.map((s) => (
                  <div key={s.label} className="flex gap-3 py-0.5 text-[12px]">
                    <span className="w-44 shrink-0 text-muted">{s.label}</span>
                    <span>{s.label === 'Default model' ? modelLabel(s.value as ModelId, modelDetails) : s.value === 'true' ? 'Yes' : s.value === 'false' ? 'No' : s.value}</span>
                  </div>
                ))}
              </>
            )}
            {preview.workspacesRoot && (
              <label className="mt-4 flex items-start gap-2 text-[12px]">
                <input type="checkbox" className="mt-0.5" checked={useRoot} onChange={(e) => setUseRoot(e.target.checked)} />
                <span>
                  Create new workspaces in Conductor's folder, <span className="text-muted">{preview.workspacesRoot.replace(/^\/Users\/[^/]+/, '~')}</span>
                </span>
              </label>
            )}
            <div className="mt-3 text-[12px] text-faint">
              {(() => {
                const conductorDir = preview.workspacesRoot?.replace(/^\/Users\/[^/]+/, '~')
                const current = (settings.workspacesRoot?.trim() || '~/choo-choo/workspaces').replace(/^\/Users\/[^/]+/, '~')
                const where = useRoot && conductorDir ? conductorDir : current
                return `Imported workspaces stay where they are${conductorDir ? ` in ${conductorDir}` : ''}; nothing is moved or copied. New workspaces you create will go in ${where}. Claude chats resume with their full history.`
              })()}
            </div>
          </>
        )}
      </div>
      <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
        <button className="rounded-md px-3 py-1.5 text-muted hover:text-fg" onClick={onClose}>
          {done ? 'Close' : 'Cancel'}
        </button>
        {preview?.found && !done && (
          <button disabled={busy || !!nothing} onClick={() => void run()} className="rounded-md bg-fg px-3 py-1.5 font-medium text-bg disabled:opacity-40">
            {busy ? 'Importing…' : nothing ? 'Nothing new to import' : `Import ${newRepos} projects and ${newWs.length} workspaces`}
          </button>
        )}
      </div>
    </Shell>
  )
}

/** A Settings row picking an alert sound, with a button to hear it. */
function SoundRow({ label, hint, value, onChange }: { label: string; hint: string; value: AlertSound | undefined; onChange: (s: AlertSound) => void }) {
  const current = value ?? 'system'
  return (
    <Row label={label} hint={hint}>
      <div className="flex items-center gap-1.5">
        <select
          className="rounded-md border border-line bg-bg px-2 py-1 outline-none"
          value={current}
          onChange={(e) => {
            const next = e.target.value as AlertSound
            onChange(next)
            playSound(next)
          }}
        >
          {ALERT_SOUNDS.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
        {isTrainSound(current) && (
          <button className="rounded-md border border-line px-2 py-1 text-[12px] text-muted hover:bg-hover hover:text-fg" title="Play it" onClick={() => playSound(current)}>
            Play
          </button>
        )}
      </div>
    </Row>
  )
}
