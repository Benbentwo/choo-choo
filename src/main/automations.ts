import { randomUUID } from 'node:crypto'
import type { Chat, Workspace } from '@shared/types'
import type { InboxPr } from '@shared/prInbox'
import {
  HELD_LIMIT,
  HOLD_MS,
  inboxEvent,
  inboxRole,
  prFindingId,
  type HeldItem,
  DEFAULT_MAX_FINDINGS,
  GITHUB_EVENTS,
  LEDGER_LIMIT,
  RUNS_LIMIT,
  diffInbox,
  diffRepoItems,
  isRepoEvent,
  isReviewEvent,
  isSchedule,
  labelMatches,
  nextRun,
  reviewUpdateEvents,
  runPrompt,
  type Automation,
  type AutomationRun,
  type AutomationTarget,
  type AutomationTrigger,
  type PrEvent,
  type RepoItem
} from '@shared/automations'
import {
  actionsOf,
  cleanActions,
  cleanConditions,
  cleanRepoPatterns,
  diffWatched,
  evaluate,
  fillTemplate,
  itemBlock,
  needs,
  triggerItems,
  type AutomationAction,
  type AutomationTestRow,
  type ConditionContext
} from '@shared/automationRules'
import * as store from './store'
import type { AutomationHooks } from './orchestrator'

/**
 * Runs automations: a timer for schedules, a GitHub poll for PR events, and Run now. Each run is
 * a turn in the automation's own chat on an orchestrator, which opens one workspace per finding.
 * The app holds the per-run cap and the ledger of findings already handled. See docs/prd/automations.md.
 */

export interface Deps {
  /** The automation's chat: a thread on its project's orchestrator, or a chat on its repo's. Made the first time. */
  chatFor(a: Automation): Promise<Chat>
  /** Starts a turn. Throws when the chat is busy. */
  send(chat: Chat, text: string): void
  isRunning(chatId: string): boolean
  /** The PR inbox, with each PR tied to its local repo where there is one. */
  loadPrs(): Promise<InboxPr[]>
  /** A repo's newest open issues and PRs, and its owner/repo on GitHub. */
  loadRepoItems(repoId: string): Promise<{ slug: string; items: RepoItem[] }>
  /** Saves state and tells the window. */
  changed(): void
  /** Open issues and PRs in a watched GitHub repo (owner/repo) or across an owner (owner/*), newest first. */
  loadWatched?(pattern: string): Promise<RepoItem[]>
  /** A PR's base branch, size, draft state and whether the person is asked to review it directly. */
  prDetails?(repo: string, number: number): Promise<Partial<PrEvent>>
  /** The signed-in GitHub login. */
  viewer?(): Promise<string | undefined>
  /** Percent USED of the 5-hour and weekly windows, when known. */
  usage?(): Promise<{ fiveHour?: number; week?: number } | null>
  /** Agents running now. */
  runningCount?(): number
  /** Adds a GitHub repo to a project (cloning it when `clone`), returning its repo id. */
  addToProject?(groupId: string, repo: string, clone: boolean): Promise<string>
  /** The id of the repo in Choo Choo for owner/repo, if it has one. */
  repoIdFor?(slug: string): Promise<string | undefined>
  /** Opens a workspace for the item (on the PR) and gives its agent the action's task. */
  openWorkspace?(a: Automation, repoId: string, item: PrEvent, action: Extract<AutomationAction, { kind: 'open_workspace' }>): Promise<Workspace>
  /** Starts a thread in the automation's project with this message. */
  startThread?(a: Automation, text: string): Promise<Chat>
  notify?(title: string, body: string): void
}

const TICK_MS = 30_000
const GITHUB_POLL_MS = 2 * 60_000

let deps: Deps | null = null
let lastGithubPoll = 0
let polling = false
/** Findings a run is opening right now, per run, so parallel calls can't pass the cap together. */
const claimed = new Map<string, Set<string>>()

const list = () => (store.get().automations ??= [])
const runs = () => (store.get().automationRuns ??= [])
const ledger = (id: string) => ((store.get().automationLedger ??= {})[id] ??= [])

export function init(d: Deps) {
  deps = d
  // A run can't still be going after a restart.
  for (const r of runs()) if (r.status === 'running') r.status = 'done'
  const t = setInterval(() => void tick(), TICK_MS)
  t.unref?.()
  setTimeout(() => void tick(), 5_000).unref?.()
}

function cleanTrigger(t: AutomationTrigger): AutomationTrigger {
  switch (t?.kind) {
    case 'hourly':
      return { kind: 'hourly', hours: Math.max(1, Math.min(24, Math.round(Number(t.hours)) || 1)) }
    case 'daily':
      return { kind: 'daily', at: /^\d{1,2}:\d{2}$/.test(t.at) ? t.at : '09:00', ...(t.weekdaysOnly ? { weekdaysOnly: true } : {}) }
    case 'weekly':
      return { kind: 'weekly', day: Math.max(0, Math.min(6, Math.round(Number(t.day)) || 0)), at: /^\d{1,2}:\d{2}$/.test(t.at) ? t.at : '09:00' }
    case 'usage_reset':
      return { kind: 'usage_reset' }
    case 'github':
      if (!GITHUB_EVENTS.some((e) => e.id === t.event)) throw new Error('Pick a GitHub event')
    {
      const repos = isRepoEvent(t.event) ? cleanRepoPatterns(t.repos) : []
      return { kind: 'github', event: t.event, ...(isRepoEvent(t.event) && t.label?.trim() ? { label: t.label.trim() } : {}), ...(repos.length ? { repos } : {}) }
    }
    default:
      return { kind: 'manual' }
  }
}

function checkTarget(t: AutomationTarget): AutomationTarget {
  const s = store.get()
  if (t?.kind === 'project') {
    if (!s.groups?.some((g) => g.id === t.groupId)) throw new Error('Pick a project')
    return { kind: 'project', groupId: t.groupId }
  }
  if (t?.kind === 'repo' && s.repos.some((r) => r.id === t.repoId)) return { kind: 'repo', repoId: t.repoId }
  throw new Error('Pick where results go')
}

/** Creates or updates an automation from the editor. */
export function save(input: Partial<Automation> & { name: string; prompt: string; trigger: AutomationTrigger; target: AutomationTarget }): Automation {
  const name = String(input.name ?? '').trim()
  const prompt = String(input.prompt ?? '').trim()
  if (!name) throw new Error('Give the automation a name')
  const trigger = cleanTrigger(input.trigger)
  const target = checkTarget(input.target)
  const conditions = cleanConditions(input.conditions, trigger)
  const actions = input.actions === undefined ? undefined : cleanActions(input.actions, trigger, target)
  if (actions && !actions.length) throw new Error('Add at least one action')
  if (!prompt && actionsOf({ actions }).some((x) => x.kind === 'ask_chat')) throw new Error('Say what the automation should check')
  const rule = {
    conditions,
    match: input.match === 'any' ? ('any' as const) : ('all' as const),
    whenBlocked: input.whenBlocked === 'skip' ? ('skip' as const) : ('wait' as const),
    ...(actions ? { actions } : {})
  }
  const maxFindings = Math.max(1, Math.min(20, Math.round(Number(input.maxFindings)) || DEFAULT_MAX_FINDINGS))
  let a = input.id ? list().find((x) => x.id === input.id) : undefined
  if (input.id && !a) throw new Error('This automation was deleted')
  const wasGithub = list().some((x) => x.enabled && x.trigger.kind === 'github')
  if (!a) {
    a = { id: randomUUID(), name, prompt, trigger, target, maxFindings, ...rule, enabled: input.enabled ?? true, createdAt: Date.now() }
    list().push(a)
  } else {
    const retimed = JSON.stringify(a.trigger) !== JSON.stringify(trigger)
    Object.assign(a, { name, prompt, trigger, target, maxFindings, ...rule, enabled: input.enabled ?? a.enabled })
    if (!actions) delete a.actions
    if (retimed) delete a.nextRunAt
  }
  a.nextRunAt = a.enabled && isSchedule(a.trigger) ? (a.nextRunAt ?? nextRun(a.trigger, Date.now())) : undefined
  // The first GitHub automation starts from where things stand now, not from an old look.
  if (!wasGithub && a.enabled && a.trigger.kind === 'github') {
    delete store.get().githubWatch
    lastGithubPoll = 0
  }
  // Same for new issues and PRs in the repos this one watches.
  if (a.enabled && a.trigger.kind === 'github' && isRepoEvent(a.trigger.event)) {
    const latest = store.get().githubWatch?.latest
    if (latest) for (const id of targetRepoIds(a)) delete latest[id]
    const watched = store.get().githubWatch?.watched
    if (watched && a.trigger.repos) for (const p of a.trigger.repos) delete watched[p]
    lastGithubPoll = 0
  }
  if (!a.enabled) dropHeld(a.id)
  deps?.changed()
  return a
}

export function setEnabled(id: string, enabled: boolean): Automation {
  const a = list().find((x) => x.id === id)
  if (!a) throw new Error('This automation was deleted')
  return save({ ...a, enabled })
}

/** Deletes an automation. Its chat, workspaces and run history stay. */
export function remove(id: string) {
  const s = store.get()
  s.automations = list().filter((a) => a.id !== id)
  if (s.automationLedger) delete s.automationLedger[id]
  dropHeld(id)
  deps?.changed()
}

const heldList = () => (store.get().automationHeld ??= [])

function dropHeld(automationId: string) {
  const s = store.get()
  if (s.automationHeld) s.automationHeld = s.automationHeld.filter((h) => h.automationId !== automationId)
}

/** The repos an automation's GitHub events may come from. */
function targetRepoIds(a: Automation): string[] {
  if (a.target.kind === 'repo') return [a.target.repoId]
  const groupId = a.target.groupId
  return store.get().groups?.find((g) => g.id === groupId)?.repoIds ?? []
}

function addRun(r: AutomationRun) {
  const all = runs()
  all.push(r)
  if (all.length > RUNS_LIMIT) all.splice(0, all.length - RUNS_LIMIT)
}

/** Starts a run. Skips it, with a note in the history, when the last run is still going. */
export async function fire(a: Automation, reason: string, events: PrEvent[] = []): Promise<AutomationRun> {
  if (!deps) throw new Error('Automations are not ready yet')
  a.lastRunAt = Date.now()
  const run: AutomationRun = { id: randomUUID(), automationId: a.id, chatId: '', startedAt: Date.now(), reason, findings: [], skipped: 0, status: 'running' }
  try {
    const chat = await deps.chatFor(a)
    run.chatId = chat.id
    if (deps.isRunning(chat.id)) {
      run.status = 'skipped'
      run.note = 'The last run was still going'
    } else {
      addRun(run)
      deps.send(chat, runPrompt(a, reason, events))
      deps.changed()
      return run
    }
  } catch (e) {
    run.status = 'error'
    run.note = (e as Error).message
  }
  addRun(run)
  deps.changed()
  return run
}

/** Run now: the person pressed it, so conditions don't apply. Actions that need a PR are skipped. */
export function runNow(id: string): Promise<AutomationRun> {
  const a = list().find((x) => x.id === id)
  if (!a) throw new Error('This automation was deleted')
  return execute(a, 'Run now')
}

// ---- If: conditions

let me: string | undefined

/** What the rule's conditions are checked against, fetching only what they use. */
async function contextFor(a: Automation, item?: PrEvent): Promise<ConditionContext> {
  const n = needs(a.conditions)
  const ctx: ConditionContext = { item, now: Date.now(), running: deps?.runningCount?.() ?? 0 }
  if (n.me) ctx.me = me ??= await deps?.viewer?.().catch(() => undefined)
  if (n.budget) {
    const u = await deps?.usage?.().catch(() => null)
    if (u?.fiveHour !== undefined) ctx.fiveHourLeft = 100 - u.fiveHour
    if (u?.week !== undefined) ctx.weekLeft = 100 - u.week
  }
  if (item?.isPr && n.prDetails && (item.base === undefined || item.size === undefined || item.isDraft === undefined || item.requestedDirectly === undefined)) {
    const more = await deps?.prDetails?.(item.repo, item.number).catch(() => undefined)
    if (more) for (const [k, v] of Object.entries(more)) if (v !== undefined && (item as unknown as Record<string, unknown>)[k] === undefined) (item as unknown as Record<string, unknown>)[k] = v
  }
  return ctx
}

function hold(a: Automation, item: PrEvent | undefined, reason: string, blockedBy: string[]) {
  const all = heldList()
  if (all.some((h) => h.automationId === a.id && (h.item?.key ?? '') === (item?.key ?? ''))) return
  all.push({ automationId: a.id, ...(item ? { item } : {}), reason, since: Date.now(), blockedBy })
  if (all.length > HELD_LIMIT) all.splice(0, all.length - HELD_LIMIT)
}

const reasonFor = (items: PrEvent[], fallback: string) => (items.length === 1 ? `${items[0].repo}#${items[0].number} ${items[0].detail}`.trim() : items.length ? `${items.length} GitHub events` : fallback)

/**
 * An event happened: check the rule's conditions for each item, hold the ones only waiting on
 * budget, time or load (When blocked: Wait), and run the actions for the rest.
 */
export async function dispatch(a: Automation, reason: string, items?: PrEvent[]): Promise<AutomationRun | undefined> {
  const wait = a.whenBlocked !== 'skip'
  if (!items) {
    const v = evaluate(a.conditions, a.match, await contextFor(a))
    if (v.pass) return execute(a, reason)
    if (v.blocked && wait) hold(a, undefined, reason, v.failed)
    else skipRun(a, reason, `Conditions not met: ${v.failed.join(', ')}`)
    deps?.changed()
    return undefined
  }
  const ok: PrEvent[] = []
  for (const item of items) {
    const v = evaluate(a.conditions, a.match, await contextFor(a, item))
    if (v.pass) ok.push(item)
    else if (v.blocked && wait) hold(a, item, reasonFor([item], reason), v.failed)
  }
  if (heldList().length) deps?.changed()
  if (!ok.length) return undefined
  return execute(a, reasonFor(ok, reason), ok)
}

function skipRun(a: Automation, reason: string, note: string) {
  addRun({ id: randomUUID(), automationId: a.id, chatId: '', startedAt: Date.now(), reason, findings: [], skipped: 0, status: 'skipped', note })
}

/** Held items whose conditions now pass run; ones held a day are dropped. */
export async function recheckHeld() {
  const held = store.get().automationHeld
  if (!deps || !held?.length) return
  const now = Date.now()
  const keep: HeldItem[] = []
  const ready = new Map<string, HeldItem[]>()
  for (const h of held) {
    const a = list().find((x) => x.id === h.automationId)
    if (!a || !a.enabled) continue
    if (now - h.since > HOLD_MS) {
      skipRun(a, h.reason, `Waited 24 hours: ${h.blockedBy.join(', ')}`)
      continue
    }
    const v = evaluate(a.conditions, a.match, await contextFor(a, h.item))
    if (v.pass) ready.set(a.id, [...(ready.get(a.id) ?? []), h])
    else if (v.blocked) keep.push({ ...h, blockedBy: v.failed })
  }
  store.get().automationHeld = keep
  deps.changed()
  for (const [id, hs] of ready) {
    const a = list().find((x) => x.id === id)!
    const mins = Math.round((now - Math.min(...hs.map((h) => h.since))) / 60_000)
    const items = hs.flatMap((h) => (h.item ? [h.item] : []))
    const reason = `${items.length ? reasonFor(items, hs[0].reason) : hs[0].reason} (waited ${mins < 60 ? `${mins}m` : `${Math.round(mins / 60)}h`})`
    await execute(a, reason, items.length ? items : undefined).catch(() => {})
  }
}

// ---- Then: actions

/**
 * Runs a rule's actions. Rules that only ask the chat (and automations made before rules) start a
 * turn in the automation's chat as before; the rest act per item, up to the cap, once per item.
 */
export async function execute(a: Automation, reason: string, items?: PrEvent[]): Promise<AutomationRun> {
  const actions = actionsOf(a)
  const direct = actions.filter((x) => x.kind !== 'ask_chat')
  if (!direct.length) return fire(a, reason, items ?? [])
  if (!deps) throw new Error('Automations are not ready yet')
  a.lastRunAt = Date.now()
  const run: AutomationRun = { id: randomUUID(), automationId: a.id, chatId: '', startedAt: Date.now(), reason, findings: [], skipped: 0, status: 'running' }
  addRun(run)
  deps.changed()
  const notes: string[] = []
  const groupId = a.target.kind === 'project' ? a.target.groupId : undefined
  let opened = 0
  for (const item of items ?? [undefined]) {
    const fid = item ? prFindingId(item) : undefined
    if (fid && ledger(a.id).includes(fid)) {
      run.skipped++
      continue
    }
    if (item && direct.some((x) => x.kind === 'open_workspace') && opened >= a.maxFindings) {
      run.skipped++
      continue
    }
    let repoId: string | undefined
    try {
      for (const act of direct) {
        if (act.kind === 'add_to_project') {
          if (!item || !groupId || !deps.addToProject) continue
          repoId = await deps.addToProject(groupId, item.repo, !!act.clone)
        } else if (act.kind === 'open_workspace') {
          if (!item || !deps.openWorkspace) continue
          repoId ??= await deps.repoIdFor?.(item.repo)
          if (!repoId) throw new Error(`${item.repo} isn't in Choo Choo yet. Add the "Add to project" action with "clone it if I don't have it" to fetch it.`)
          const ws = await deps.openWorkspace(a, repoId, item, act)
          ws.automationId = a.id
          opened++
          run.findings.push({ id: fid!, title: `${item.repo.split('/').pop()}#${item.number} ${item.title}`.slice(0, 80), workspaceId: ws.id })
        } else if (act.kind === 'start_thread') {
          if (!deps.startThread) continue
          const chat = await deps.startThread(a, [fillTemplate(act.prompt, item), ...(item ? [itemBlock(item)] : [])].join('\n'))
          run.chatId ||= chat.id
        } else if (act.kind === 'notify') {
          deps.notify?.(a.name, item ? `${item.repo}#${item.number} ${item.title}` : reason)
        }
      }
      if (fid) {
        const l = ledger(a.id)
        l.push(fid)
        if (l.length > LEDGER_LIMIT) l.splice(0, l.length - LEDGER_LIMIT)
      }
    } catch (e) {
      notes.push(`${item ? `${item.repo}#${item.number}: ` : ''}${(e as Error).message}`)
    }
    deps.changed()
  }
  if (notes.length) run.note = notes.join('; ')
  // The chat decides about the items too, in the same run.
  if (actions.some((x) => x.kind === 'ask_chat')) {
    try {
      const chat = await deps.chatFor(a)
      if (deps.isRunning(chat.id)) run.note = [run.note, 'The chat was still busy with the last run'].filter(Boolean).join('; ')
      else {
        run.chatId = chat.id
        deps.send(chat, runPrompt(a, reason, items ?? []))
        deps.changed()
        return run
      }
    } catch (e) {
      run.note = [run.note, (e as Error).message].filter(Boolean).join('; ')
    }
  }
  run.status = notes.length && !run.findings.length && (items?.length ?? 1) === notes.length ? 'error' : 'done'
  deps.changed()
  return run
}

// ---- Test this rule

/** Checks a rule (saved or not) against recent items without running anything. */
export async function test(input: Partial<Automation> & { trigger: AutomationTrigger; target: AutomationTarget }): Promise<{ rows: AutomationTestRow[]; note?: string }> {
  if (!deps) throw new Error('Automations are not ready yet')
  const trigger = cleanTrigger(input.trigger)
  const a = { ...input, id: input.id ?? 'test', trigger, conditions: cleanConditions(input.conditions, trigger), match: input.match === 'any' ? 'any' : 'all' } as Automation
  if (triggerItems(trigger) === 'none') {
    const v = evaluate(a.conditions, a.match, await contextFor(a))
    return { rows: [{ title: 'Right now', pass: v.pass, blocked: v.blocked, failed: v.failed }] }
  }
  const t = trigger as Extract<AutomationTrigger, { kind: 'github' }>
  let items: PrEvent[] = []
  if (isRepoEvent(t.event)) {
    if (t.repos?.length && deps.loadWatched) {
      for (const p of t.repos) items.push(...diffWatched(p, [], await deps.loadWatched(p).catch(() => [])).events)
    } else {
      for (const id of targetRepoIds(a)) {
        const r = await deps.loadRepoItems(id).catch(() => null)
        if (r) items.push(...diffRepoItems(r.slug, 0, r.items).events)
      }
    }
    items = items.filter((e) => e.event === t.event && labelMatches(e, t.label))
  } else {
    const role = inboxRole(t.event)
    items = (await deps.loadPrs()).filter((p) => p.roles.includes(role)).map((p) => inboxEvent(p, t.event))
  }
  items = items.sort((x, y) => y.number - x.number).slice(0, 20)
  const rows: AutomationTestRow[] = []
  for (const item of items) {
    const v = evaluate(a.conditions, a.match, await contextFor(a, item))
    rows.push({ title: `${item.repo}#${item.number} ${item.title}`, url: item.url, pass: v.pass, blocked: v.blocked, failed: v.failed })
  }
  return { rows, ...(rows.length ? {} : { note: 'Nothing to check it against right now.' }) }
}

/** The latest run in this chat, while it's going or after: findings the person asks for later count toward it too. */
function latestRun(chatId: string): AutomationRun | undefined {
  const all = runs()
  for (let i = all.length - 1; i >= 0; i--) if (all[i].chatId === chatId && all[i].status !== 'skipped') return all[i]
  return undefined
}

/** start_workspace's cap and ledger, for a turn in an automation's chat. */
export function hooksFor(chat: Chat): AutomationHooks | undefined {
  const a = chat.automationId ? list().find((x) => x.id === chat.automationId) : undefined
  if (!a) return undefined
  const current = () => latestRun(chat.id)
  return {
    name: a.name,
    chatId: chat.id,
    maxFindings: a.maxFindings,
    claim: (findingId) => {
      const run = current()
      const held = run ? (claimed.get(run.id) ?? new Set<string>()) : new Set<string>()
      if (ledger(a.id).includes(findingId) || held.has(findingId)) {
        if (run) run.skipped++
        return `an earlier run of this automation already opened a workspace for ${findingId}.`
      }
      if (run && run.findings.length + held.size >= a.maxFindings) {
        run.skipped++
        return `this run already opened ${a.maxFindings} workspaces, the most it may. Mention the rest in your summary.`
      }
      held.add(findingId)
      if (run) claimed.set(run.id, held)
      return undefined
    },
    release: (findingId) => {
      const run = current()
      if (run) claimed.get(run.id)?.delete(findingId)
    },
    record: (findingId, title, ws: Workspace) => {
      ws.automationId = a.id
      const l = ledger(a.id)
      l.push(findingId)
      if (l.length > LEDGER_LIMIT) l.splice(0, l.length - LEDGER_LIMIT)
      const run = current()
      if (run) {
        claimed.get(run.id)?.delete(findingId)
        run.findings.push({ id: findingId, title, workspaceId: ws.id })
      }
      deps?.changed()
    }
  }
}

/** Marks the run in this chat finished when its turn ends. */
export function onTurnDone(chat: Chat) {
  if (!chat.automationId) return
  const run = latestRun(chat.id)
  if (!run || run.status !== 'running') return
  run.status = chat.status === 'error' ? 'error' : 'done'
  claimed.delete(run.id)
  deps?.changed()
}

async function tick() {
  // Automations run while projects are on (Settings › Projects › Project threads).
  if (!store.get().settings.experimentalProjects) return
  const now = Date.now()
  for (const a of list()) {
    if (!a.enabled || !isSchedule(a.trigger)) continue
    a.nextRunAt ??= nextRun(a.trigger, now)
    if (a.nextRunAt !== undefined && now >= a.nextRunAt) {
      a.nextRunAt = nextRun(a.trigger, now)
      await dispatch(a, 'Scheduled')
    }
  }
  if (now - lastGithubPoll >= GITHUB_POLL_MS) {
    await pollGithub()
    await recheckHeld().catch(() => {})
  }
}

/** Whether a rule's events must come from its target's repos: unless it names repos itself (Repo is …). */
const scopedToTarget = (a: Automation) => !(a.conditions ?? []).some((c) => c.field === 'repo' && c.op === 'is')

/** PRs you review changed for you: start the automations listening for that, for PRs in their repos. */
export async function onReviewUpdates(updates: { pr: InboxPr; reasons: { label: string; key: string }[] }[]) {
  const watching = list().filter((a) => a.enabled && a.trigger.kind === 'github' && a.trigger.event === 'review_update')
  if (!deps || !watching.length || !store.get().settings.experimentalProjects) return
  const events = reviewUpdateEvents(updates)
  const repoOf = new Map(updates.map((u) => [`${u.pr.repo}#${u.pr.number}`, u.pr.repoId]))
  for (const a of watching) {
    const repos = targetRepoIds(a)
    const mine = events.filter((e) => !scopedToTarget(a) || repos.includes(repoOf.get(`${e.repo}#${e.number}`) ?? ''))
    if (!mine.length) continue
    const reason = mine.length === 1 ? `${mine[0].repo}#${mine[0].number} ${mine[0].detail}` : `${mine.length} PRs changed for you`
    await dispatch(a, reason, mine).catch(() => {})
  }
}

/** Looks at GitHub and starts the GitHub-event automations that match what changed. */
export async function pollGithub() {
  const watching = list().filter((a) => a.enabled && a.trigger.kind === 'github')
  if (!deps || polling || !watching.length) return
  polling = true
  lastGithubPoll = Date.now()
  try {
    const event = (a: Automation) => (a.trigger.kind === 'github' ? a.trigger : undefined)
    // Review updates arrive from reviewWatch (onReviewUpdates), not from comparing two polls.
    const fromInbox = watching.filter((a) => !isRepoEvent(event(a)!.event) && !isReviewEvent(event(a)!.event))
    const fromRepos = watching.filter((a) => isRepoEvent(event(a)!.event) && !event(a)!.repos?.length)
    const fromWatched = watching.filter((a) => isRepoEvent(event(a)!.event) && !!event(a)!.repos?.length)
    const found: { a: Automation; events: PrEvent[] }[] = []

    if (fromInbox.length) {
      const prs = await deps.loadPrs()
      const s = store.get()
      const { events, next } = diffInbox(s.githubWatch, prs)
      s.githubWatch = next
      const repoOf = new Map(prs.map((p) => [`${p.repo}#${p.number}`, p.repoId]))
      for (const a of fromInbox) {
        const repos = targetRepoIds(a)
        found.push({ a, events: events.filter((e) => e.event === event(a)!.event && (!scopedToTarget(a) || repos.includes(repoOf.get(`${e.repo}#${e.number}`) ?? ''))) })
      }
    }

    if (fromRepos.length) {
      const s = store.get()
      const watch = (s.githubWatch ??= { review: [], checks: {}, decision: {} })
      const latest = (watch.latest ??= {})
      const byRepo = new Map<string, PrEvent[]>()
      for (const repoId of new Set(fromRepos.flatMap(targetRepoIds))) {
        try {
          const { slug, items } = await deps.loadRepoItems(repoId)
          const d = diffRepoItems(slug, latest[repoId], items)
          if (d.latest !== undefined) latest[repoId] = d.latest
          byRepo.set(repoId, d.events)
        } catch {
          // Not on GitHub, or gh can't see it: skip this repo.
        }
      }
      for (const a of fromRepos) {
        const t = event(a)!
        found.push({ a, events: targetRepoIds(a).flatMap((id) => byRepo.get(id) ?? []).filter((e) => e.event === t.event && labelMatches(e, t.label)) })
      }
    }
    if (fromWatched.length && deps.loadWatched) {
      const s = store.get()
      const watch = (s.githubWatch ??= { review: [], checks: {}, decision: {} })
      const seen = (watch.watched ??= {})
      const byPattern = new Map<string, PrEvent[]>()
      for (const p of new Set(fromWatched.flatMap((a) => event(a)!.repos!))) {
        try {
          const d = diffWatched(p, seen[p], await deps.loadWatched(p))
          seen[p] = d.seen
          byPattern.set(p, d.events)
        } catch {
          // gh can't see it (private, renamed): skip it this poll.
        }
      }
      for (const a of fromWatched) {
        const t = event(a)!
        const evs = new Map<string, PrEvent>()
        for (const p of t.repos!) for (const e of byPattern.get(p) ?? []) if (e.event === t.event && labelMatches(e, t.label)) evs.set(e.key, e)
        found.push({ a, events: [...evs.values()] })
      }
    }
    store.save()

    for (const { a, events } of found) {
      if (!events.length) continue
      await dispatch(a, reasonFor(events, 'GitHub event'), events)
    }
  } catch {
    // gh missing or offline: try again next poll.
  } finally {
    polling = false
  }
}

/** The usage window reset and Up next started: run each "When my usage window resets" automation once. */
export function onUsageReset() {
  if (!deps) return
  for (const a of list()) {
    if (!a.enabled || a.trigger.kind !== 'usage_reset') continue
    if (runs().some((r) => r.automationId === a.id && r.status === 'running')) continue
    void dispatch(a, 'Usage window reset').catch(() => {})
  }
}
