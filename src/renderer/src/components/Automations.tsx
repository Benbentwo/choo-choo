import { lightsGap } from '../platform'
import { useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { TitleBarSpacer } from './TitleBarSpacer'
import { DAYS, DEFAULT_MAX_FINDINGS, GITHUB_EVENTS, describeTrigger, isRepoEvent, type Automation, type AutomationRun, type AutomationTarget, type AutomationTrigger, type GithubEvent } from '@shared/automations'
import {
  ACTIONS,
  WORKSPACE_TASKS,
  actionsOf,
  describeRule,
  fieldInfo,
  fieldsFor,
  type ActionKind,
  type AutomationAction,
  type AutomationTestRow,
  type Condition,
  type ConditionField,
  type WorkspaceTask
} from '@shared/automationRules'
import { useStore, refreshState, reportError } from '../store'
import { IconPlay, IconPlus, IconSidebar } from '../icons'

/**
 * The Automations page: checks that run on a schedule, a GitHub event or a button press, and open
 * a workspace per finding. Each one sends its results to a project thread or to a repo.
 */
export function AutomationsPage() {
  const { automations, automationRuns, automationHeld, sidebarOpen } = useStore(
    useShallow((s) => ({ automations: s.automations, automationRuns: s.automationRuns, automationHeld: s.automationHeld, sidebarOpen: s.sidebarOpen }))
  )
  const [editing, setEditing] = useState<Automation | 'new' | null>(null)
  const lastRun = useMemo(() => {
    const m = new Map<string, AutomationRun>()
    for (const r of automationRuns) m.set(r.automationId, r)
    return m
  }, [automationRuns])
  const recent = [...automationRuns].reverse().slice(0, 25)

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="drag flex h-11 shrink-0 items-center gap-2 px-3">
        <TitleBarSpacer />
        {!sidebarOpen && (
          <button title="Show sidebar" className={`no-drag ${lightsGap()} rounded p-1 text-muted hover:bg-hover`} onClick={() => useStore.getState().set({ sidebarOpen: true })}>
            <IconSidebar width={16} height={16} />
          </button>
        )}
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col overflow-y-auto px-6 pt-6 pb-10">
        <div className="mb-1 flex items-center gap-3">
          <h1 className="flex-1 text-[20px] font-[650] tracking-[-0.02em]">Automations</h1>
          <button className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-[12px] font-medium text-white hover:opacity-90" onClick={() => setEditing('new')}>
            <IconPlus width={13} height={13} /> New automation
          </button>
        </div>
        <p className="mb-5 text-[13px] text-muted">
          Rules that run on a schedule or a GitHub event: <span className="text-fg">When</span> something happens, <span className="text-fg">if</span> your conditions match, <span className="text-fg">then</span> route it to a project, open a workspace, review it, or ask a chat. They run while Choo Choo is open.
        </p>

        {editing && <Editor initial={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}

        {automations.length ? (
          // shrink-0: overflow-hidden drops the flex item's min-height, so a long run list squashed the table to its border.
          <div className="shrink-0 overflow-hidden rounded-lg border border-line">
            <div className="grid grid-cols-[44px_3fr_1.1fr_1.4fr_80px] gap-3 border-b border-line px-3 py-2 text-[11px] font-medium tracking-wide text-faint uppercase">
              <span />
              <span>Rule</span>
              <span>Results go to</span>
              <span>Last run</span>
              <span />
            </div>
            {automations.map((a) => (
              <Row key={a.id} a={a} run={lastRun.get(a.id)} held={automationHeld.filter((h) => h.automationId === a.id).length} onEdit={() => setEditing(a)} />
            ))}
          </div>
        ) : (
          !editing && (
            <div className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-muted">
              <div className="mb-1 text-fg">No automations yet</div>
              <div className="text-[12px]">For example: every weekday at 9:00, find new bugs in your issue tracker and open a workspace to fix each one.</div>
            </div>
          )
        )}

        <div className="mt-5 rounded-lg border border-line px-4 py-3 text-[12px] text-muted">
          <div className="mb-1 text-[11px] font-medium tracking-wide text-faint uppercase">Results go to</div>
          <div>
            <span className="text-fg">A project</span>: runs post in a thread named after the automation, and the workspaces list under the project like any other work.
          </div>
          <div>
            <span className="text-fg">A repo</span>: runs post in a chat on the repo's orchestrator, and the workspaces list under the repo.
          </div>
          <div className="mt-1.5">Runs can use Linear and Notion from Settings › Integrations, and any MCP server Claude Code has. A finding that already got a workspace never gets a second one.</div>
        </div>

        {automationHeld.length > 0 && (
          <>
            <h2 className="mt-7 mb-2 text-[13px] font-medium">Waiting</h2>
            <div className="divide-y divide-line rounded-lg border border-line" data-held>
              {automationHeld.map((h) => (
                <div key={`${h.automationId}:${h.item?.key ?? ''}`} className="flex items-center gap-2 px-3 py-2 text-[12px]">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                  <span className="w-24 shrink-0 text-faint">{when(h.since)}</span>
                  <span className="truncate font-medium">{automations.find((a) => a.id === h.automationId)?.name ?? 'Deleted automation'}</span>
                  <span className="truncate text-muted">{h.item ? `${h.item.repo}#${h.item.number} ${h.item.title}` : h.reason}</span>
                  <span className="flex-1" />
                  <span className="shrink-0 text-muted">until {h.blockedBy.join(', ')}</span>
                </div>
              ))}
            </div>
          </>
        )}

        {recent.length > 0 && (
          <>
            <h2 className="mt-7 mb-2 text-[13px] font-medium">Recent runs</h2>
            <div className="divide-y divide-line rounded-lg border border-line">
              {recent.map((r) => (
                <RunRow key={r.id} r={r} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function when(ts: number): string {
  const d = new Date(ts)
  const today = new Date().toDateString() === d.toDateString()
  return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function runSummary(r: AutomationRun): string {
  if (r.status === 'running') return 'running…'
  if (r.status === 'skipped') return `skipped: ${r.note ?? ''}`
  if (r.status === 'error') return `failed${r.note ? `: ${r.note}` : ''}`
  const n = r.findings.length
  return n ? `${n} new workspace${n === 1 ? '' : 's'}` : 'nothing new'
}

function useTargetName() {
  const { groups, repos } = useStore(useShallow((s) => ({ groups: s.groups, repos: s.repos })))
  return (t: AutomationTarget): { name: string; kind: string } => {
    if (t.kind === 'project') return { name: groups.find((g) => g.id === t.groupId)?.name ?? 'Deleted project', kind: 'project thread' }
    return { name: repos.find((r) => r.id === t.repoId)?.name ?? 'Removed repo', kind: 'repo' }
  }
}

/** Opens the chat a run posted in. */
function openChat(chatId: string) {
  const st = useStore.getState()
  const chat = st.chats.find((c) => c.id === chatId)
  if (!chat) return
  st.setActiveChat(chat.workspaceId, chat.id)
  st.selectWorkspace(chat.workspaceId)
}

function Row({ a, run, held, onEdit }: { a: Automation; run?: AutomationRun; held: number; onEdit: () => void }) {
  const target = useTargetName()(a.target)
  const [busy, setBusy] = useState(false)
  const toggle = async () => {
    try {
      await window.api.setAutomationEnabled(a.id, !a.enabled)
      await refreshState()
    } catch (e) {
      reportError(e)
    }
  }
  const runNow = async () => {
    setBusy(true)
    try {
      await window.api.runAutomation(a.id)
      await refreshState()
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="group grid grid-cols-[44px_3fr_1.1fr_1.4fr_80px] items-center gap-3 border-b border-line px-3 py-2.5 last:border-b-0 hover:bg-hover/50">
      <button
        role="switch"
        aria-checked={a.enabled}
        title={a.enabled ? 'On: click to pause' : 'Paused: click to turn on'}
        onClick={() => void toggle()}
        className={`relative h-[18px] w-[32px] rounded-full transition-colors ${a.enabled ? 'bg-accent' : 'bg-line'}`}
      >
        <span className={`absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white transition-all ${a.enabled ? 'left-[16px]' : 'left-[2px]'}`} />
      </button>
      <button className="min-w-0 text-left" onClick={onEdit} title="Edit">
        <div className="truncate font-medium hover:underline">{a.name}</div>
        <div className="line-clamp-2 text-[12px] text-muted">{describeRule(a, describeTrigger)}</div>
      </button>
      <span className="truncate">
        {target.name} <span className="text-faint">· {target.kind}</span>
      </span>
      <span className="truncate text-[12px] text-muted">
        {!a.enabled ? 'paused' : run ? `${when(run.startedAt)} · ${runSummary(run)}` : a.nextRunAt ? `next ${when(a.nextRunAt)}` : 'not run yet'}
        {a.enabled && held > 0 && <span className="text-accent"> · {held} waiting</span>}
      </span>
      <span className="flex justify-end gap-1">
        {run?.chatId && (
          <button className="rounded px-1.5 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-fg" onClick={() => openChat(run.chatId)} title="Open the chat its runs post in">
            Chat
          </button>
        )}
        <button className="rounded p-1 text-muted hover:bg-hover hover:text-fg disabled:opacity-40" disabled={busy} onClick={() => void runNow()} title="Run now">
          <IconPlay width={13} height={13} />
        </button>
      </span>
    </div>
  )
}

function RunRow({ r }: { r: AutomationRun }) {
  const { automationName, hasChat } = useStore(
    useShallow((s) => ({
      automationName: s.automations.find((x) => x.id === r.automationId)?.name,
      hasChat: !!r.chatId && s.chats.some((c) => c.id === r.chatId)
    }))
  )
  return (
    <div className="px-3 py-2 text-[12px]">
      <div className="flex items-center gap-2">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${r.status === 'running' ? 'bg-accent' : r.status === 'error' ? 'bg-del' : r.status === 'skipped' ? 'bg-faint' : 'bg-add'}`} />
        <span className="w-24 shrink-0 text-faint">{when(r.startedAt)}</span>
        <span className="truncate font-medium">{automationName ?? 'Deleted automation'}</span>
        <span className="truncate text-muted">{r.reason}</span>
        <span className="flex-1" />
        <span className="shrink-0 text-muted">{runSummary(r)}</span>
        {hasChat && (
          <button className="shrink-0 rounded px-1.5 text-muted hover:bg-hover hover:text-fg" onClick={() => openChat(r.chatId)}>
            Open
          </button>
        )}
      </div>
      {r.findings.length > 0 && (
        <div className="mt-1 ml-[118px] flex flex-wrap gap-1.5">
          {r.findings.map((f) => (
            <button
              key={f.workspaceId}
              className="rounded border border-line px-1.5 py-0.5 text-muted hover:bg-hover hover:text-fg"
              title={f.id}
              onClick={() => {
                const st = useStore.getState()
                if (st.workspaces.some((w) => w.id === f.workspaceId)) st.selectWorkspace(f.workspaceId)
              }}
            >
              {f.title || f.id}
            </button>
          ))}
          {r.skipped > 0 && <span className="px-1 py-0.5 text-faint">{r.skipped} skipped</span>}
        </div>
      )}
    </div>
  )
}

type WhenKind = 'hourly' | 'daily' | 'weekdays' | 'weekly' | 'github' | 'manual' | 'usage_reset'

function whenKind(t: AutomationTrigger): WhenKind {
  if (t.kind === 'daily') return t.weekdaysOnly ? 'weekdays' : 'daily'
  return t.kind
}

const input = 'w-full rounded-md border border-line bg-bg px-2.5 py-1.5 outline-none focus:border-accent'
const select = 'rounded-md border border-line bg-bg px-2 py-1.5 outline-none'
const card = 'space-y-2 rounded-md border border-line bg-bg/40 px-3 py-3'
const cardTitle = 'text-[11px] font-semibold tracking-wide text-faint uppercase'

/** A condition row the editor starts with when + Condition picks a field. */
function newCondition(field: ConditionField): Condition {
  const f = fieldInfo(field)!
  const op = f.ops[0]
  return { field, op: op.id, ...(op.noValue ? {} : { value: field === 'budget_5h' ? '50' : field === 'budget_week' ? '20' : field === 'time' ? '09:00-18:00' : field === 'agents' ? '3' : '' }) }
}

function newAction(kind: ActionKind): AutomationAction {
  if (kind === 'open_workspace') return { kind, task: 'review' }
  if (kind === 'start_thread') return { kind, prompt: 'Look at {url} and suggest how we should handle it.' }
  return { kind } as AutomationAction
}

/** The automation editor: When (event), If (conditions), Then (actions), read top to bottom. */
function Editor({ initial, onDone }: { initial: Automation | null; onDone: () => void }) {
  const { groups, repos } = useStore(useShallow((s) => ({ groups: s.groups, repos: s.repos })))
  const [name, setName] = useState(initial?.name ?? '')
  const [prompt, setPrompt] = useState(initial?.prompt ?? '')
  const t = initial?.trigger
  const [kind, setKind] = useState<WhenKind>(t ? whenKind(t) : 'daily')
  const [hours, setHours] = useState(t?.kind === 'hourly' ? t.hours : 2)
  const [at, setAt] = useState(t && 'at' in t ? t.at : '09:00')
  const [day, setDay] = useState(t?.kind === 'weekly' ? t.day : 1)
  const [event, setEvent] = useState<GithubEvent>(t?.kind === 'github' ? t.event : 'review_requested')
  const [label, setLabel] = useState(t?.kind === 'github' ? (t.label ?? '') : '')
  const [watch, setWatch] = useState(t?.kind === 'github' ? (t.repos ?? []).join(', ') : '')
  const firstTarget = (): string => (groups[0] ? `project:${groups[0].id}` : repos[0] ? `repo:${repos[0].id}` : '')
  const [target, setTarget] = useState(initial ? `${initial.target.kind}:${initial.target.kind === 'project' ? initial.target.groupId : initial.target.repoId}` : firstTarget())
  const [max, setMax] = useState(initial?.maxFindings ?? DEFAULT_MAX_FINDINGS)
  const [conditions, setConditions] = useState<Condition[]>(initial?.conditions ?? [])
  const [match, setMatch] = useState<'all' | 'any'>(initial?.match ?? 'all')
  const [whenBlocked, setWhenBlocked] = useState<'wait' | 'skip'>(initial?.whenBlocked ?? 'wait')
  const [actions, setActions] = useState<AutomationAction[]>(initial ? actionsOf(initial) : [{ kind: 'ask_chat' }])
  const [saving, setSaving] = useState(false)
  const [tested, setTested] = useState<{ rows: AutomationTestRow[]; note?: string } | 'running' | null>(null)

  const trigger = (): AutomationTrigger => {
    switch (kind) {
      case 'hourly':
        return { kind: 'hourly', hours }
      case 'daily':
        return { kind: 'daily', at }
      case 'weekdays':
        return { kind: 'daily', at, weekdaysOnly: true }
      case 'weekly':
        return { kind: 'weekly', day, at }
      case 'github': {
        const list = watch
          .split(/[,\s]+/)
          .map((x) => x.trim())
          .filter(Boolean)
        return { kind: 'github', event, ...(isRepoEvent(event) && label.trim() ? { label: label.trim() } : {}), ...(isRepoEvent(event) && list.length ? { repos: list } : {}) }
      }
      case 'usage_reset':
        return { kind: 'usage_reset' }
      default:
        return { kind: 'manual' }
    }
  }
  const parsedTarget = (): AutomationTarget => {
    const [k, id] = target.split(':')
    return k === 'project' ? { kind: 'project', groupId: id } : { kind: 'repo', repoId: id }
  }
  const trig = trigger()
  const fields = fieldsFor(trig)
  const shown = conditions.filter((c) => fields.some((f) => f.id === c.field))
  const isProject = target.startsWith('project:')
  const hasItems = trig.kind === 'github'
  const allowed = ACTIONS.filter((x) => (!x.needsItem || hasItems) && (!x.needsProject || isProject))
  const live = actions.filter((x) => allowed.some((y) => y.id === x.kind))
  const canAdd = allowed.filter((x) => !live.some((y) => y.kind === x.id))
  const asksChat = live.some((x) => x.kind === 'ask_chat')
  const deferrable = shown.some((c) => fieldInfo(c.field)?.deferrable)

  const draft = () => ({
    ...(initial ? { id: initial.id, enabled: initial.enabled } : {}),
    name,
    prompt,
    trigger: trig,
    target: parsedTarget(),
    maxFindings: max,
    conditions: shown,
    match,
    whenBlocked,
    actions: live
  })

  const submit = async () => {
    setSaving(true)
    try {
      await window.api.saveAutomation(draft())
      await refreshState()
      onDone()
    } catch (e) {
      reportError(e)
    } finally {
      setSaving(false)
    }
  }
  const remove = async () => {
    if (!initial) return
    try {
      await window.api.deleteAutomation(initial.id)
      await refreshState()
      onDone()
    } catch (e) {
      reportError(e)
    }
  }
  const runTest = async () => {
    setTested('running')
    try {
      setTested(await window.api.testAutomation(draft()))
    } catch (e) {
      setTested(null)
      reportError(e)
    }
  }
  const setCond = (i: number, c: Partial<Condition>) => setConditions(shown.map((x, j) => (j === i ? { ...x, ...c } : x)))
  const setAct = (i: number, a: Partial<AutomationAction>) => setActions(live.map((x, j) => (j === i ? ({ ...x, ...a } as AutomationAction) : x)))

  return (
    <div className="mb-5 space-y-3 rounded-lg border border-accent/40 bg-raised/40 px-4 py-4" data-automation-editor>
      <div className="font-medium">{initial ? 'Edit automation' : 'New automation'}</div>
      <input autoFocus className={input} placeholder="Name, e.g. Review new PRs in web" value={name} onChange={(e) => setName(e.target.value)} />

      <div className={card}>
        <div className={cardTitle}>When</div>
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <select className={select} value={kind} onChange={(e) => setKind(e.target.value as WhenKind)} aria-label="When">
            <option value="hourly">Every few hours</option>
            <option value="daily">Every day</option>
            <option value="weekdays">Weekdays</option>
            <option value="weekly">Once a week</option>
            <option value="github">On a GitHub event</option>
            <option value="usage_reset">When my usage window resets</option>
            <option value="manual">Only when I run it</option>
          </select>
          {kind === 'hourly' && (
            <>
              every
              <input type="number" min={1} max={24} className={`${select} w-16`} value={hours} onChange={(e) => setHours(Number(e.target.value))} />
              hours
            </>
          )}
          {kind === 'weekly' && (
            <select className={select} value={day} onChange={(e) => setDay(Number(e.target.value))}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          )}
          {(kind === 'daily' || kind === 'weekdays' || kind === 'weekly') && (
            <>
              at
              <input type="time" className={select} value={at} onChange={(e) => setAt(e.target.value)} />
            </>
          )}
          {kind === 'github' && (
            <select className={select} value={event} onChange={(e) => setEvent(e.target.value as GithubEvent)} aria-label="GitHub event">
              {GITHUB_EVENTS.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.label}
                </option>
              ))}
            </select>
          )}
          {kind === 'github' && isRepoEvent(event) && <input className={`${select} w-32`} placeholder="Any label" value={label} onChange={(e) => setLabel(e.target.value)} title="Only items with this label. Leave empty for all." />}
        </div>
        {kind === 'github' && isRepoEvent(event) && (
          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span className="text-muted">in</span>
            <input
              className={`${select} min-w-[260px] flex-1`}
              placeholder="The repos below, or owner/repo, owner/* (comma separated)"
              value={watch}
              onChange={(e) => setWatch(e.target.value)}
              aria-label="Repos to watch"
              title="GitHub repos to watch. They don't have to be in Choo Choo yet. Leave empty to watch the project's or repo's own repos."
            />
          </div>
        )}
        {kind === 'github' && (
          <div className="text-[12px] text-faint">
            Checked every two minutes while Choo Choo is open. {GITHUB_EVENTS.find((e) => e.id === event)?.hint}
          </div>
        )}
      </div>

      <div className={card}>
        <div className="flex items-center gap-2">
          <div className={`${cardTitle} flex-1`}>If</div>
          {shown.length > 1 && (
            <select className={`${select} py-0.5 text-[12px]`} value={match} onChange={(e) => setMatch(e.target.value as 'all' | 'any')} aria-label="Match">
              <option value="all">All of these</option>
              <option value="any">Any of these</option>
            </select>
          )}
        </div>
        {shown.length === 0 && <div className="text-[12px] text-faint">Always. Add conditions to narrow it down: repo, author, labels, size, or how much of your usage window is left.</div>}
        {shown.map((c, i) => {
          const f = fieldInfo(c.field)!
          const op = f.ops.find((o) => o.id === c.op) ?? f.ops[0]
          return (
            <div key={i} className="flex flex-wrap items-center gap-2 text-[13px]" data-condition={c.field}>
              <select className={select} value={c.field} onChange={(e) => setConditions(shown.map((x, j) => (j === i ? newCondition(e.target.value as ConditionField) : x)))} aria-label="Field">
                {fields.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
              <select className={select} value={op.id} onChange={(e) => setCond(i, { op: e.target.value as Condition['op'] })} aria-label="Operator">
                {f.ops.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
              {!op.noValue && (
                <>
                  <input
                    className={`${select} ${f.unit ? 'w-20' : 'min-w-[180px] flex-1'}`}
                    placeholder={f.placeholder}
                    value={c.value ?? ''}
                    onChange={(e) => setCond(i, { value: e.target.value })}
                    aria-label={`${f.label} value`}
                  />
                  {f.unit && <span className="text-muted">{f.unit}</span>}
                </>
              )}
              <span className="flex-1" />
              <button className="rounded px-1.5 text-muted hover:bg-hover hover:text-fg" title="Remove condition" onClick={() => setConditions(shown.filter((_, j) => j !== i))}>
                ×
              </button>
            </div>
          )
        })}
        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          <select
            className={`${select} py-0.5 text-[12px] text-muted`}
            value=""
            onChange={(e) => e.target.value && setConditions([...shown, newCondition(e.target.value as ConditionField)])}
            aria-label="Add condition"
          >
            <option value="">+ Condition</option>
            {fields.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
          {deferrable && (
            <label className="flex items-center gap-1.5 text-muted">
              When only budget, time or agents don't match:
              <select className={`${select} py-0.5 text-[12px]`} value={whenBlocked} onChange={(e) => setWhenBlocked(e.target.value as 'wait' | 'skip')} aria-label="When blocked">
                <option value="wait">Wait for them (up to a day)</option>
                <option value="skip">Skip it</option>
              </select>
            </label>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="w-28 text-muted">Results go to</span>
        <select className={select} value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Results go to">
          {groups.length > 0 && (
            <optgroup label="Projects">
              {groups.map((g) => (
                <option key={g.id} value={`project:${g.id}`}>
                  {g.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Repos">
            {repos
              .filter((r) => !r.hidden)
              .map((r) => (
                <option key={r.id} value={`repo:${r.id}`}>
                  {r.name}
                </option>
              ))}
          </optgroup>
        </select>
      </div>

      <div className={card}>
        <div className={cardTitle}>Then</div>
        {live.map((a, i) => {
          const info = ACTIONS.find((x) => x.id === a.kind)!
          return (
            <div key={a.kind} className="space-y-1.5 rounded-md border border-line bg-raised/40 px-3 py-2" data-action={a.kind}>
              <div className="flex items-center gap-2 text-[13px]">
                <span className="w-5 text-faint">{i + 1}.</span>
                <span className="font-medium">{info.label}</span>
                <span className="truncate text-[12px] text-faint">{info.hint}</span>
                <span className="flex-1" />
                <button className="rounded px-1.5 text-muted hover:bg-hover hover:text-fg" title="Remove action" onClick={() => setActions(live.filter((_, j) => j !== i))}>
                  ×
                </button>
              </div>
              {a.kind === 'add_to_project' && (
                <label className="ml-7 flex items-center gap-2 text-[12px] text-muted">
                  <input type="checkbox" checked={!!a.clone} onChange={(e) => setAct(i, { clone: e.target.checked })} />
                  Clone the repo if I don't have it yet
                </label>
              )}
              {a.kind === 'open_workspace' && (
                <div className="ml-7 space-y-1.5">
                  <select className={select} value={a.task} onChange={(e) => setAct(i, { task: e.target.value as WorkspaceTask })} aria-label="Task">
                    {WORKSPACE_TASKS.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.label}
                      </option>
                    ))}
                  </select>
                  {a.task === 'review' && <div className="text-[12px] text-faint">Drafts review comments into the Review tab for you to check and post. Nothing is posted to GitHub.</div>}
                  {a.task === 'custom' && (
                    <textarea className={`${input} min-h-[64px] resize-y`} placeholder="What the agent should do. {title}, {url}, {repo}, {number} and {author} fill in." value={a.prompt ?? ''} onChange={(e) => setAct(i, { prompt: e.target.value })} />
                  )}
                </div>
              )}
              {a.kind === 'ask_chat' && (
                <textarea
                  className={`${input} ml-7 min-h-[80px] w-[calc(100%-1.75rem)] resize-y`}
                  placeholder="What to check and what counts as a finding. For example: look for issues labelled bug in the tracker created since the last run. Open a workspace for each to reproduce and fix it, with a PR."
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                />
              )}
              {a.kind === 'start_thread' && (
                <textarea className={`${input} ml-7 min-h-[56px] w-[calc(100%-1.75rem)] resize-y`} value={a.prompt} onChange={(e) => setAct(i, { prompt: e.target.value })} />
              )}
            </div>
          )
        })}
        {canAdd.length > 0 && (
          <select className={`${select} py-0.5 text-[12px] text-muted`} value="" onChange={(e) => e.target.value && setActions([...live, newAction(e.target.value as ActionKind)])} aria-label="Add action">
            <option value="">+ Action</option>
            {canAdd.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="w-28 text-muted">At most</span>
        <input type="number" min={1} max={20} className={`${select} w-16`} value={max} onChange={(e) => setMax(Number(e.target.value))} />
        <span className="text-muted">new workspaces per run</span>
      </div>

      {tested && (
        <div className="rounded-md border border-line px-3 py-2 text-[12px]" data-test-results>
          {tested === 'running' ? (
            <div className="text-muted">Checking…</div>
          ) : (
            <>
              <div className="mb-1 text-muted">{tested.note ?? 'Nothing ran. This is what the rule would do with recent items:'}</div>
              {tested.rows.map((r, i) => (
                <div key={i} className="flex items-baseline gap-2 py-0.5">
                  <span className={`w-20 shrink-0 ${r.pass ? 'text-add' : r.blocked ? 'text-accent' : 'text-faint'}`}>{r.pass ? 'Would run' : r.blocked ? 'Would wait' : 'No match'}</span>
                  <span className="truncate">{r.title}</span>
                  {!r.pass && <span className="truncate text-faint">· {r.failed.join(', ')}</span>}
                </div>
              ))}
            </>
          )}
        </div>
      )}

      <div className="flex items-center gap-2 pt-1">
        {initial && (
          <button className="rounded-md px-2.5 py-1 text-[12px] text-del hover:bg-del/10" onClick={() => void remove()}>
            Delete
          </button>
        )}
        <button className="rounded-md px-2.5 py-1 text-[12px] text-muted hover:bg-hover hover:text-fg" onClick={() => void runTest()} title="Check the rule against recent items. Nothing runs.">
          Test this rule
        </button>
        <div className="flex-1" />
        <button className="rounded-md px-3 py-1 text-[12px] text-muted hover:bg-hover hover:text-fg" onClick={onDone}>
          Cancel
        </button>
        <button
          className="rounded-md bg-accent px-3 py-1 text-[12px] font-medium text-white hover:opacity-90 disabled:opacity-50"
          disabled={saving || !name.trim() || (asksChat && !prompt.trim()) || !live.length || !target}
          onClick={() => void submit()}
        >
          {initial ? 'Save' : 'Create'}
        </button>
      </div>
    </div>
  )
}
