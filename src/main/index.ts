import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, nativeTheme, Notification, powerMonitor, powerSaveBlocker, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { homedir, hostname } from 'node:os'
import { basename, join } from 'node:path'
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { saveFile } from './fileSave'
import type { LinkPreviewResult, SourceOption, WorkspaceSource } from '@shared/types'
import type { Automation, PrEvent } from '@shared/automations'
import { workspaceTask, type AutomationAction } from '@shared/automationRules'
import { REVIEW_PROMPT } from '@shared/reviewPrompts'
import type { Artifact, Chat, ChatItem, FeedbackOptions, FilePreview, PrInfo, PromptCustom, Repo, RepoGroup, Settings, Workspace } from '@shared/types'
import { diffBase } from '@shared/stack'
import { archiveKeepsFolder, inPlaceRefusal, inPlaceSourceError, newWorkspaceInPlace, renamesBranch, runsSetup } from '@shared/workspaceMode'
import { MAX_IMAGE_BYTES, imageMime, isImageFile, type ImageDiff, type ImageSide } from '@shared/images'
import { orderByIds } from '@shared/sidebarOrder'
import { editMenuItems } from '@shared/editMenu'
import type { PrDiffTarget, ReviewDraft, ReviewEvent } from '@shared/prReview'
import { normalizeExtras, normalizeTelemetry, telemetryEnv } from '@shared/types'
import { isClaudeModel, modelName, providerOfModel, PROVIDERS } from '@shared/models'
import { alertSound, isTrainSound, type AlertKind } from '@shared/sounds'
import { RESUME_PROMPT, chatsToResume, interruptNote } from '@shared/restart'
import { contextNow, sessionUsage } from './usage'
import * as store from './store'
import * as git from './git'
import * as agent from './agent'
import * as pty from './pty'
import * as terminalRun from './terminalRun'
import { RUNS_ENV } from '@shared/runInTerminal'
import { agentShellEnv, missingWindowsTools, scriptEnv, scriptShell } from './shell'
import { expandHome, isInside } from './paths'
import { namesInUse, pickCityName } from './names'
import { readScripts } from './scripts'
import { listCommands } from './commands'
import * as gh from './github'
import * as stack from './stack'
import { startPrWatch } from './prWatch'
import { suggestName, suggestTitleFromChats } from './naming'
import * as updates from './updater'
import * as whatsNew from './whatsNew'
import { registerUiComment } from './uiComment'
import { registerUiAsk } from './uiAsk'
import * as conductor from './conductorImport'
import { cliOutputStyles, modelDetails } from './models'
import { initLimitsHistory, subscriptionLimits } from './limits'
import * as usageHistory from './usageHistory'
import { buildDashboard, usageCsv, usageHistorySettings, windowDetail } from '@shared/usageHistory'
import { listOutputStyles } from './claudeOptions'
import * as mcp from './mcp'
import * as plugins from './plugins'
import { resolveTheme, titleBarOverlay } from '@shared/themes'
import { autoSync, registerShareIpc } from './shareIpc'
import * as orchestrator from './orchestrator'
import * as reviewMem from './reviewMemory'
import * as automations from './automations'
import * as continueWork from './continueWork'
import { AUTO_UPDATE_PREFIX, projectThreads, resolveNote, routerChat, shouldAutoResolve, telemetryTags, threadTitle, threadWorkspaces, updateTarget, type PrState } from '@shared/projects'
import * as reflection from './reflect'
import { isReflectTarget, type ReflectProposal } from '@shared/reflect'
import { onModelPicked } from '@shared/modelSwitch'
import * as archive from './archive'
import * as mentions from './mentions'
import * as remote from './remote'
import * as duet from './duet'
import { makeDuetHost } from './duetHost'
import * as localMcp from './localMcp'
import { outsideToolset } from './outsideApps'
import { outsideAppConfig, outsideHttpConfig } from '@shared/localMcp'
import { normalizeDuet, type DuetAction } from '@shared/duet'
import * as desktop from './desktop'
import * as checkIn from './checkIn'
import * as claudeArtifacts from './artifacts'
import { CHECK_IN_COMMAND, isStatusQuestion } from '@shared/liveStatus'
import * as cloud from './cloud'
import { registerIntegrationsIpc } from './integrations'
import * as notion from './integrations/notion'
import { isNotionLink, linkContext, parseSlackLink } from '@shared/linkSources'
import * as addonHost from './addonHost'
import { originUrl, githubSlug } from './share'
import { prBranch, type PrInbox } from '@shared/prInbox'
import { workspaceForPr } from '@shared/workspaceFor'
import { activeGlobs, normalizeReviewSettings } from '@shared/reviewUpdates'
import { memoryForReview } from '@shared/reviewLessons'
import * as interdiff from './interdiff'
import { linkPreview } from './linkPreview'
import * as reviewWatch from './reviewWatch'
import { freshSessionDue, holdUpdate, sessionRecap } from '@shared/usageSavings'
import { adoptThreadPick, pickFor, cleanRoleModels, type ModelRole } from '@shared/roleModels'
import { orchestratorModel } from '@shared/geminiOrchestrator'
import { followPrBase, prRef, syncWorkspaceBranch } from './workspacePr'
import * as projectEdits from './projectEdits'
import { EFFORT_IDS, MODEL_IDS } from './projectEdits'

let win: BrowserWindow | null = null

const WORKSPACES_ROOT = join(homedir(), 'choo-choo', 'workspaces')
const REPOS_ROOT = join(homedir(), 'choo-choo', 'repos')

function send(channel: string, ...args: unknown[]) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
  addonHost.appEvent(channel, args[0])
}

function findWs(id: string): Workspace {
  const ws = store.get().workspaces.find((w) => w.id === id)
  if (!ws) throw new Error(`Unknown workspace ${id}`)
  return ws
}

function findChat(id: string): Chat {
  const c = store.get().chats.find((x) => x.id === id)
  if (!c) throw new Error(`Unknown chat ${id}`)
  return c
}

/** Env vars scripts and agents see. Conductor-compatible names plus CHOO_ aliases. */
function workspaceEnv(ws: Workspace): Record<string, string> {
  const repo = store.get().repos.find((r) => r.id === ws.repoId)
  const index = store.get().workspaces.filter((w) => !w.archived).findIndex((w) => w.id === ws.id)
  const port = String(55000 + Math.max(0, index) * 10)
  const vars: Record<string, string> = {
    ROOT_PATH: repo?.path ?? '',
    WORKSPACE_NAME: ws.name,
    WORKSPACE_PATH: ws.path,
    DEFAULT_BRANCH: repo?.defaultBranch ?? 'main',
    PORT: port
  }
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(vars)) {
    env[`CONDUCTOR_${k}`] = v
    env[`CHOO_${k}`] = v
  }
  return env
}

function scriptsFor(ws: Workspace) {
  const repo = store.get().repos.find((r) => r.id === ws.repoId)
  const fromFiles = readScripts(ws.path, repo?.path ?? ws.path)
  return fromFiles.source || !repo?.scripts ? fromFiles : { ...repo.scripts, source: 'app settings' }
}

const workspacesRoot = () => {
  const r = store.get().settings.workspacesRoot?.trim()
  return r ? resolve(expandHome(r, homedir())) : WORKSPACES_ROOT
}

function runScript(ws: Workspace, kind: 'setup' | 'run'): boolean {
  if (kind === 'setup' && !runsSetup(ws)) return false
  const cmd = scriptsFor(ws)[kind]
  if (!cmd) return false
  const id = `${ws.id}:${kind}`
  pty.kill(id)
  send('script:started', ws.id, kind)
  pty.create(
    id,
    ws.path,
    workspaceEnv(ws),
    (i, d) => send('pty:data', i, d),
    (i, c) => send('pty:exit', i, c),
    cmd,
    `\x1b[2m$ ${cmd}\x1b[0m\r\n`
  )
  return true
}

async function addRepo(path: string): Promise<Repo> {
  const root = await git.repoRoot(path)
  const s = store.get()
  const existing = s.repos.find((r) => r.path === root)
  if (existing) {
    existing.hidden = false
    store.save()
    return existing
  }
  const repo: Repo = { id: randomUUID(), name: basename(root), path: root, defaultBranch: await git.defaultBranch(root), githubOwner: await git.githubOwner(root) }
  s.repos.push(repo)
  s.recentPaths = [root, ...(s.recentPaths ?? []).filter((p) => p !== root)].slice(0, 10)
  store.save()
  return repo
}

function newChat(workspaceId: string): Chat {
  const chat: Chat = {
    id: randomUUID(),
    workspaceId,
    title: 'New chat',
    model: store.get().settings.defaultModel,
    effort: store.get().settings.defaultEffort,
    permission: store.get().settings.defaultPermission,
    status: 'idle',
    createdAt: Date.now()
  }
  store.get().chats.push(chat)
  store.save()
  return chat
}

/** A workspace's latest non-review chat, or a new one when it has none. */
function chatFor(ws: Workspace): Chat {
  const chats = store.get().chats.filter((c) => c.workspaceId === ws.id)
  return chats.filter((c) => !c.review).at(-1) ?? chats.at(-1) ?? newChat(ws.id)
}

const projectDeps: projectEdits.Deps = {
  changed: () => send('state:changed'),
  reopenThread: (thread) => void setThreadResolved(thread, false, 'person'),
  checkThreadResolve: (threadId) => void checkThreadResolve(threadId)
}

/**
 * `reuse`: for a PR source, hand back the workspace already holding that PR instead of failing on its branch.
 * Only the PRs page and link cards ask for it; other callers (orchestrator, New Workspace) make their own
 * decision, so they never take over a workspace the person opened.
 */
async function createWorkspace(repoId: string, source?: WorkspaceSource, folders: string[] = [], opts: { baseRef?: string; branch?: string; reuse?: boolean } = {}) {
  const s = store.get()
  const repo = s.repos.find((r) => r.id === repoId)
  if (!repo) throw new Error('Unknown repo')
  if (newWorkspaceInPlace(s.settings, repo)) return createInPlaceWorkspace(repo, source, folders)
  const prefix = store.get().settings.branchPrefix.trim() || (await git.branchPrefix(repo.path))
  const dir = join(workspacesRoot(), repo.name)
  const name = pickCityName(await namesInUse(repo.path, dir, s.workspaces.filter((w) => w.repoId === repoId).map((w) => w.name), prefix))
  let baseRef = opts.baseRef ?? (await git.baseRefFor(repo.path, repo.defaultBranch))
  mkdirSync(dir, { recursive: true })
  const path = join(dir, name)
  let branch: string
  let title = name
  let named = false
  let context: string | undefined
  let prNumber: number | undefined
  if (source?.kind === 'branch') {
    branch = source.name
    await git.addWorktreeForRemoteBranch(repo.path, path, branch)
    title = branch
    named = true
  } else if (source?.kind === 'pr') {
    const pr = await gh.prHead(repo.path, source.number)
    branch = pr.isCrossRepository ? `pr-${source.number}` : pr.headRefName
    // One workspace per PR: a second worktree on its branch would fail, so reuse the one already there.
    const existing = opts.reuse ? workspaceForPr(s.workspaces, repoId, { number: source.number, branch }) : undefined
    if (existing) return { workspace: existing, chat: chatFor(existing), context: undefined }
    if (pr.isCrossRepository) await git.addWorktreeForPull(repo.path, path, source.number, branch)
    else await git.addWorktreeForPrBranch(repo.path, path, source.number, branch)
    title = `#${source.number} ${pr.title}`
    named = true
    prNumber = source.number
    // Compare with the branch the PR merges into, which isn't always the default branch.
    if (pr.baseRefName && !opts.baseRef) baseRef = await git.baseRefFor(repo.path, pr.baseRefName)
  } else {
    branch = opts.branch ?? `${prefix}/${name}`
    try {
      await git.addWorktree(repo.path, path, branch, baseRef)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (!/already exists/.test(msg)) throw e
      throw new Error(
        `Workspace name "${name}" collided with something left over: ${msg.split('\n').find((l) => l.includes('already exists'))?.trim() ?? msg}. ` +
          `Delete the leftover branch (git branch -D ${branch}) or folder (${path}) and try again.`
      )
    }
    if (source?.kind === 'issue') {
      const issue = await gh.issueText(repo.path, source.number)
      context = gh.issueContext(source.number, issue)
    } else if (source?.kind === 'notion') {
      // Signed in to Notion here: fetch the page. Otherwise it is a pasted link the agent reads itself.
      context = notion.connected() ? notion.pageContext(await notion.fetchPage(source.id)) : linkContext('Notion', source.id)
    } else if (source?.kind === 'slack') {
      context = linkContext('Slack', source.url)
    }
  }
  const workspace: Workspace = { id: randomUUID(), repoId, name, branch, ...(prNumber ? { prNumber } : {}), ...(source?.kind === 'issue' ? { issueNumber: source.number } : {}), baseRef, path, title, named, createdAt: Date.now() }
  s.workspaces.push(workspace)
  const chat = newChat(workspace.id)
  if (folders.length) chat.additionalDirectories = [...new Set(folders)]
  runScript(workspace, 'setup')
  return { workspace, chat, context }
}

/**
 * Experimental in-place workspace (shared/workspaceMode.ts): works in the repo's own checkout on whatever
 * branch is checked out. Makes no worktree or branch, fetches nothing and runs no setup script. Its base is
 * the commit checked out now, so Changes shows what happened since it started (plus edits already there).
 */
async function createInPlaceWorkspace(repo: Repo, source: WorkspaceSource | undefined, folders: string[]) {
  const refusal = inPlaceSourceError(source)
  if (refusal) throw new Error(refusal)
  const s = store.get()
  const name = pickCityName(new Set(s.workspaces.filter((w) => w.repoId === repo.id).map((w) => w.name)))
  const branch = (await git.currentBranch(repo.path)) ?? 'HEAD'
  const baseRef = (await git.git(repo.path, ['rev-parse', 'HEAD']).catch(() => '')).trim() || branch
  let context: string | undefined
  if (source?.kind === 'issue') context = gh.issueContext(source.number, await gh.issueText(repo.path, source.number))
  else if (source?.kind === 'notion') context = notion.connected() ? notion.pageContext(await notion.fetchPage(source.id)) : linkContext('Notion', source.id)
  else if (source?.kind === 'slack') context = linkContext('Slack', source.url)
  const workspace: Workspace = {
    id: randomUUID(),
    repoId: repo.id,
    name,
    branch,
    ...(source?.kind === 'issue' ? { issueNumber: source.number } : {}),
    baseRef,
    path: repo.path,
    title: name,
    named: false,
    createdAt: Date.now(),
    inPlace: true
  }
  s.workspaces.push(workspace)
  const chat = newChat(workspace.id)
  if (folders.length) chat.additionalDirectories = [...new Set(folders)]
  return { workspace, chat, context }
}

/** The PRs page's list, with each PR tied to its local project and any workspace already on its branch. */
async function loadPrInbox(): Promise<PrInbox> {
  const prs = await gh.prInbox()
  const s = store.get()
  const bySlug = new Map<string, string>()
  await Promise.all(
    s.repos.map(async (r) => {
      if (r.githubOwner === '' || !existsSync(r.path)) return
      const slug = githubSlug(await originUrl(r.path).catch(() => ''))
      if (slug && !bySlug.has(slug)) bySlug.set(slug, r.id)
    })
  )
  for (const p of prs) {
    const repoId = bySlug.get(p.repo.toLowerCase())
    if (!repoId) continue
    p.repoId = repoId
    p.workspaceId = workspaceForPr(s.workspaces, repoId, { number: p.number, branch: prBranch(p) })?.id
  }
  return { prs, fetchedAt: Date.now() }
}

async function previewConductor() {
  if (!existsSync(conductor.CONDUCTOR_DB)) return { found: false, repos: [], workspaces: [], archivedSkipped: 0, settings: [] }
  const s = store.get()
  const data = await conductor.withConductorDb(conductor.CONDUCTOR_DB, conductor.readConductor)
  return conductor.preview(data, { repoPaths: s.repos.map((r) => r.path), workspacePaths: s.workspaces.map((w) => w.path) })
}

async function importConductor(opts: { useWorkspacesRoot: boolean }) {
  const s = store.get()
  const result = { repos: 0, workspaces: 0, chats: 0, messages: 0 }
  await conductor.withConductorDb(conductor.CONDUCTOR_DB, async (db) => {
    const data = conductor.readConductor(db)
    const repoIds = new Map<string, string>()
    for (const r of data.repos) {
      if (!existsSync(r.root_path)) continue
      const had = s.repos.some((x) => x.path === r.root_path)
      let repo: Repo
      try {
        repo = await addRepo(r.root_path)
      } catch {
        continue // not a git repo any more
      }
      if (!had) {
        result.repos++
        repo.hidden = !!r.hidden
      }
      repo.scripts ??= conductor.repoScripts(r)
      repoIds.set(r.id, repo.id)
    }
    for (const { ws, repo, sessions } of conductor.activeWorkspaces(data)) {
      const repoId = repoIds.get(repo.id)
      if (!repoId || s.workspaces.some((w) => w.path === ws.workspace_path)) continue
      const ours = s.repos.find((r) => r.id === repoId)!
      const target = ws.intended_target_branch || ours.defaultBranch
      const workspace: Workspace = {
        id: randomUUID(),
        repoId,
        name: ws.directory_name,
        branch: ws.branch || (await git.currentBranch(ws.workspace_path!)) || ws.directory_name,
        baseRef: await git.baseRefFor(ours.path, target),
        path: ws.workspace_path!,
        title: ws.workspace_name || ws.pr_title || ws.directory_name,
        named: true,
        createdAt: Date.parse(ws.created_at.replace(' ', 'T') + 'Z') || Date.now()
      }
      s.workspaces.push(workspace)
      result.workspaces++
      for (const cs of sessions) {
        const items = conductor.convertMessages(conductor.readMessages(db, cs.id))
        const chat = newChat(workspace.id)
        chat.title = cs.title && cs.title !== 'Untitled' ? cs.title : chat.title
        chat.model = conductor.mapModel(cs.model, cs.agent_type)
        chat.effort = conductor.mapEffort(cs.claude_effort_level, chat.effort)
        chat.planMode = cs.permission_mode === 'plan' || undefined
        // Same worktree path, so Claude Code can resume the Conductor session with its full context.
        if (isClaudeModel(chat.model) && cs.claude_session_id) chat.sdkSessionId = cs.claude_session_id
        chat.createdAt = Date.parse(cs.created_at.replace(' ', 'T') + 'Z') || chat.createdAt
        store.replaceItems(chat.id, items)
        result.chats++
        result.messages += items.length
      }
      if (!sessions.length) newChat(workspace.id)
    }
    const set = data.settings
    if (set.default_model) s.settings.defaultModel = conductor.mapModel(set.default_model, null)
    if (opts.useWorkspacesRoot) {
      const root = conductor.workspacesRootOf(data)
      if (root) s.settings.workspacesRoot = root
    }
  })
  store.save()
  send('state:changed')
  return result
}

async function listSources(repoId: string, kind: WorkspaceSource['kind'], query: string): Promise<SourceOption[]> {
  const repo = store.get().repos.find((r) => r.id === repoId)
  if (!repo) throw new Error('Unknown repo')
  if (kind === 'pr') return gh.listPrs(repo.path, query)
  if (kind === 'issue') return gh.listIssues(repo.path, query)
  if (kind === 'notion') {
    if (notion.connected()) return notion.search(query)
    // No Notion sign-in in Choo Choo: a pasted link still works, read by the agent's own Notion tools.
    return isNotionLink(query) ? [{ source: { kind: 'notion', id: query.trim() }, title: 'Notion page', detail: 'Your agent reads it with its Notion tools' }] : []
  }
  if (kind === 'slack') {
    const t = parseSlackLink(query)
    return t ? [{ source: { kind: 'slack', url: query.trim() }, title: 'Slack thread', detail: 'Your agent reads it with its Slack tools' }] : []
  }
  const q = query.toLowerCase()
  return (await git.remoteBranches(repo.path))
    .filter((b) => b.name.toLowerCase().includes(q))
    .slice(0, 100)
    .map((b) => ({ source: { kind: 'branch', name: b.name }, title: b.name, detail: b.when }))
}

/** After the first prompt, give the workspace a real title and rename its branch to match (until it is pushed). */
async function nameWorkspace(ws: Workspace, prompt: string) {
  ws.named = true
  store.save()
  const { title, slug } = await suggestName(prompt)
  ws.title = title
  if (slug && renamesBranch(ws)) {
    const prefix = ws.branch.includes('/') ? ws.branch.slice(0, ws.branch.lastIndexOf('/') + 1) : ''
    const next = `${prefix}${slug}`
    if (next !== ws.branch && (await git.renameBranch(ws.path, ws.branch, next))) ws.branch = next
  }
  store.save()
  send('state:changed')
}

const emitChat = (chatId: string, payload: object) => send('chat:event', { chatId, ...payload })

/** Messages the person sent while a turn couldn't take them (non-Claude CLI, or the turn was ending), per chat. */
const afterTurn = new Map<string, { text: string; images: string[] }[]>()

/**
 * A message the person typed. While Claude is working it goes into the running turn, steered
 * or queued per Settings; when the turn can't take it, it waits and is sent when the turn ends.
 */
function sendFromPerson(chat: Chat, text: string, images: string[], whileRunning?: 'steer' | 'queue') {
  // Writing to a resolved thread (here or through the orchestrator chat) reopens it.
  if (chat.resolved) setThreadResolved(chat, false, 'message')
  // `/desktop` (or `/app`) hands the chat to Claude desktop, as it does in Claude Code's terminal.
  if (desktop.DESKTOP_COMMAND.test(text.trim()) && !images.length && isClaudeModel(chat.model)) {
    const ws = findWs(chat.workspaceId)
    return desktop.openInDesktop(chat, ws, agentEnv(ws, chat), emitChat).then(() => undefined)
  }
  // `/btw <question>`, or a bare "how's it going?" sent mid-turn, gets a side answer now; the turn keeps going untouched.
  const btw = text.trim().match(CHECK_IN_COMMAND)
  if (!images.length && (btw || (agent.isRunning(chat.id) && isStatusQuestion(text)))) {
    const ws = findWs(chat.workspaceId)
    void checkIn.checkIn(chat, ws, btw ? btw[1] : text, agentEnv(ws, chat), emitChat)
    return
  }
  // Out of usage: hold the message in Up next instead of sending it into a refused turn.
  if (!agent.isRunning(chat.id) && continueWork.isLimited() && isClaudeModel(chat.model)) {
    const { position } = continueWork.add(chat.id, text, { top: !!chat.paused, images: images.slice(0, 10) })
    emitChat(chat.id, { item: { id: randomUUID(), kind: 'note', text: `You're out of usage for this window. Your message is #${position} in Up next and will be sent when the window resets.`, ts: Date.now() } })
    return
  }
  if (!agent.isRunning(chat.id)) return sendToChat(chat, text, images)
  if (agent.pushMessage(chat, text, images.slice(0, 10), whileRunning ?? store.get().settings.whileRunning ?? 'steer', emitChat)) return
  afterTurn.set(chat.id, [...(afterTurn.get(chat.id) ?? []), { text, images }])
  emitChat(chat.id, { item: { id: randomUUID(), kind: 'note', text: `Your message will be sent when ${isClaudeModel(chat.model) ? 'Claude' : modelName(chat.model)} finishes.`, ts: Date.now() } })
}

/** Starts a turn. Fire and forget; progress arrives through chat:event. */
function sendToChat(chat: Chat, text: string, images: string[] = [], opts: { fromAdvisor?: boolean; afterRestart?: boolean; noSuggestion?: boolean } = {}) {
  if (agent.isRunning(chat.id)) throw new Error('Agent is already running in this chat')
  // An automatic update waking a resolved thread shows it again until it is read.
  if (chat.resolved) setThreadResolved(chat, false, 'auto')
  const ws = findWs(chat.workspaceId)
  const repo = store.get().repos.find((r) => r.id === ws.repoId)
  if (!ws.named) void nameWorkspace(ws, text)
  let extra: Parameters<typeof agent.send>[8]
  if (ws.orchestrator && repo) {
    const scope = scopeFor(ws, repo)
    // The orchestrator's tools run on Claude, or on Gemini with the experimental switch (shared/geminiOrchestrator.ts).
    chat.model = orchestratorModel(chat.model, store.get().settings)
    const role = projectRole(ws, chat)
    if (role?.kind === 'thread' && chat.title === 'New thread') {
      chat.title = threadTitle(text)
      store.save()
      send('state:changed')
    }
    const run = automations.hooksFor(chat)
    const savings = store.get().settings.usageSavings !== false
    // A project chat made before role models existed gets its role's model once; the person's pick stands after.
    if (role?.kind === 'router' && !chat.rolePicked) {
      Object.assign(chat, pickFor('router', store.get().settings, groupOf(ws)), { rolePicked: true })
      store.save()
      emitChat(chat.id, { chat })
    }
    // A thread made while threads ran on the default model moves to the thread role's model once.
    if (role?.kind === 'thread' && !chat.rolePicked) {
      Object.assign(chat, adoptThreadPick(chat, store.get().settings, groupOf(ws)) ?? {}, { rolePicked: true })
      store.save()
      emitChat(chat.id, { chat })
    }
    if (savings && !opts.afterRestart) freshSessionIfIdle(chat)
    // Gemini has no system prompt to append to, so memory always rides with the turn there.
    const memoryInTurn = savings || !isClaudeModel(chat.model)
    extra = (sdk) => orchestrator.queryOptions(sdk, scope, orchestratorHost, addonHost.toolsets(), role, run, memoryInTurn ? { chat } : undefined)
    // Nobody is waiting on an automatic update's reply, so it skips the suggested next prompt.
    if (savings && text.startsWith(AUTO_UPDATE_PREFIX)) opts = { ...opts, noSuggestion: true }
  }
  // After a new thread is titled, so its telemetry carries the title.
  const env = agentEnv(ws, chat)
  void agent.send(chat, ws, text, env, emitChat, onChatDone, images.slice(0, 10), notifyAsk, extra, opts)
}

/**
 * Usage savings: an orchestrator chat (project chat or thread) idle past the prompt cache's lifetime
 * would write its whole long conversation into the cache again. Above a size, start a fresh session
 * instead, told the latest messages by a recap built here (no model call). See shared/usageSavings.ts.
 */
function freshSessionIfIdle(chat: Chat) {
  if (!chat.sdkSessionId || chat.forkAt !== undefined || !isClaudeModel(chat.model)) return
  const items = store.chatItems(chat.id)
  const last = items.at(-1)?.ts
  if (!last) return
  const context = contextNow(chat.sdkSessionId, { contextWindow: chat.contextWindow })
  if (!freshSessionDue({ idleMs: Date.now() - last, contextTokens: context?.used })) return
  chat.handoff = sessionRecap({ title: chat.title, items })
  chat.sdkSessionId = undefined
  chat.lastUuid = undefined
  const note: ChatItem = { id: randomUUID(), kind: 'note', text: 'Started a fresh session to save usage: this conversation was long and idle for over an hour. Claude got a recap of the latest messages.', ts: Date.now() }
  store.upsertItem(chat.id, note)
  emitChat(chat.id, { item: note })
  store.save()
}

/**
 * Picks up turns that a restart, quit or crash cut off: each chat gets a message in its own session
 * telling Claude to carry on. Out of usage, they join Up next instead. With the setting off they just
 * get a note. See shared/restart.ts.
 */
function resumeInterrupted() {
  const st = store.get()
  const marked = st.chats.filter((c) => c.interrupted)
  if (!marked.length) return
  const resume = new Set(st.settings.resumeAfterRestart ? chatsToResume(marked, st.workspaces, existsSync).map((c) => c.id) : [])
  for (const chat of marked) {
    const why = chat.interrupted!
    chat.interrupted = undefined
    // The app quit before the stopped turn could finish its tool cards; close them out.
    for (const it of store.chatItems(chat.id))
      if (it.kind === 'tool' && it.result === undefined) {
        const done: ChatItem = { ...it, result: 'Cut off by the restart', isError: true }
        store.upsertItem(chat.id, done)
        emitChat(chat.id, { item: done })
      }
    try {
      if (!resume.has(chat.id) || agent.isRunning(chat.id)) {
        const note: ChatItem = { id: randomUUID(), kind: 'note', text: interruptNote(why.reason), ts: Date.now() }
        store.upsertItem(chat.id, note)
        emitChat(chat.id, { item: note })
      } else if (continueWork.isLimited() && isClaudeModel(chat.model)) continueWork.add(chat.id, RESUME_PROMPT, { top: true })
      else sendToChat(chat, RESUME_PROMPT, [], { afterRestart: true })
    } catch (e) {
      console.warn('[resume]', chat.id, (e as Error).message)
    }
  }
  store.save()
  send('state:changed')
}

/** With projects on, a project orchestrator's first chat routes messages and the rest are threads. */
function projectRole(ws: Workspace, chat: Chat): orchestrator.ProjectRole | undefined {
  if (!ws.groupId || !store.get().settings.experimentalProjects) return undefined
  const router = routerChat(store.get().chats, ws.id)
  const kind = chat.thread || (router && router.id !== chat.id) ? 'thread' : 'router'
  return {
    kind,
    chatId: chat.id,
    title: chat.title,
    threads: {
      list: () => projectThreads(store.get().chats, ws.id),
      create: (title) => newThread(ws, title),
      forward: (c, t, images = []) => {
        autoWakes.delete(c.id)
        sendFromPerson(c, t, images)
      },
      resolve: (c, resolved) => setThreadResolved(c, resolved, resolved ? 'agent' : 'message')
    }
  }
}

/** A new thread on a project's orchestrator, reading the same repos as its orchestrator chat. */
function newThread(ws: Workspace, title = 'New thread'): Chat {
  const chat = newChat(ws.id)
  chat.thread = true
  chat.title = title
  Object.assign(chat, pickFor('thread', store.get().settings, groupOf(ws)), { rolePicked: true })
  const router = routerChat(store.get().chats, ws.id)
  if (router?.additionalDirectories) chat.additionalDirectories = [...router.additionalDirectories]
  store.save()
  send('state:changed')
  return chat
}

/**
 * Resolves a project thread (hidden from the sidebar, never deleted) or reopens it, with a note in
 * its transcript. A reopen by the person, or a message from them, records reopenedAt so the app
 * waits for newer work before resolving it again. See docs/prd/projects.md.
 */
function setThreadResolved(chat: Chat, resolved: boolean, by: NonNullable<Chat['resolvedBy']> | 'message') {
  if (!chat.thread || !!chat.resolved === resolved) return chat
  if (resolved) {
    chat.resolved = true
    chat.resolvedAt = Date.now()
    chat.resolvedBy = by === 'message' ? 'person' : by
  } else {
    chat.resolved = undefined
    chat.resolvedAt = undefined
    chat.resolvedBy = undefined
    // An automatic update waking the thread doesn't count: the app may resolve it again once read.
    if (by !== 'auto') chat.reopenedAt = Date.now()
  }
  const note: ChatItem = { id: randomUUID(), kind: 'note', text: resolveNote(resolved, by), ts: Date.now() }
  store.upsertItem(chat.id, note)
  emitChat(chat.id, { item: note })
  store.save()
  send('state:changed')
  return chat
}

/** Threads being checked right now, so overlapping triggers don't call gh twice. */
const resolveChecks = new Set<string>()

/**
 * Resolves a thread on its own once every workspace it owns is archived or has a merged or closed PR
 * (Settings.autoResolveThreads, on unless turned off). Runs when a PR changes, a workspace is
 * archived, a turn ends, or the person reads the thread's last reply.
 */
async function checkThreadResolve(threadId: string | undefined) {
  const st = store.get()
  if (!threadId || !st.settings.experimentalProjects || st.settings.autoResolveThreads === false || resolveChecks.has(threadId)) return
  const thread = st.chats.find((c) => c.id === threadId)
  if (!thread?.thread) return
  const owned = threadWorkspaces(thread.id, st.workspaces)
  // Cheap checks first, as if every PR were merged: nothing to ask GitHub about a busy or unread thread.
  if (!shouldAutoResolve(thread, owned, () => 'MERGED')) return
  resolveChecks.add(threadId)
  try {
    const states = new Map<string, PrState>()
    for (const w of owned) {
      if (w.archived) continue
      // No PR, or gh couldn't say (offline, signed out): still open, try again on the next trigger.
      const pr = await gh.prForBranch(w.path, prRef(w))
      if (!pr || pr.state === 'OPEN') return
      states.set(w.id, pr.state)
    }
    // Re-read: the thread may have started a turn or new work while gh answered.
    const now = store.get()
    const fresh = now.chats.find((c) => c.id === threadId)
    if (fresh && shouldAutoResolve(fresh, threadWorkspaces(fresh.id, now.workspaces), (id) => states.get(id))) setThreadResolved(fresh, true, 'auto')
  } finally {
    resolveChecks.delete(threadId)
  }
}

/** What an orchestrator directs: its repo, or every repo in its project group. */
function scopeFor(ws: Workspace, repo: Repo): orchestrator.Scope {
  if (!ws.groupId) return orchestrator.repoScope(repo)
  const s = store.get()
  const group = s.groups?.find((g) => g.id === ws.groupId)
  if (!group) throw new Error('This project group was deleted')
  const scope = orchestrator.groupScope(group, s.repos)
  if (!scope.repos.length) throw new Error('Add a repository to this project group first')
  return scope
}

const cloudOut = { onData: (i: string, d: string) => send('pty:data', i, d), onExit: (i: string, c: number) => send('pty:exit', i, c), stateChanged: () => send('state:changed') }

/** Notices a branch the agent checked out in the worktree, so PR lookups follow it. See workspacePr.ts. */
async function catchUpBranch(ws: Workspace) {
  if (!(await syncWorkspaceBranch(ws))) return
  store.save()
  send('state:changed')
  send('pr:changed', ws.id)
}

/** Moves the workspace's diff base to the branch its open PR merges into, when they differ. */
async function followPr(ws: Workspace, pr: PrInfo | null) {
  const repo = store.get().repos.find((r) => r.id === ws.repoId)
  if (!repo || !(await followPrBase(ws, repo.path, pr).catch(() => false))) return
  store.save()
  send('state:changed')
}

/** The workspace, caught up with the branch checked out in it, for looking up its PR. */
async function wsForPr(id: string) {
  const ws = findWs(id)
  await catchUpBranch(ws)
  return ws
}

/** Clones a git URL or GitHub owner/repo into the repos folder (or `dir`) and adds it to Choo Choo. */
async function cloneAndAdd(url: string, dir?: string): Promise<Repo> {
  url = url.trim()
  const root = dir?.trim() ? resolve(expandHome(dir.trim(), homedir())) : REPOS_ROOT
  // owner/repo shorthand (or a github.com URL) clones through gh, so private repos use the gh login.
  const gh_ = url.match(/^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1]
  if (!gh_ && !/^(https:\/\/|git@|ssh:\/\/)/.test(url)) throw new Error('Enter owner/repo, or an https or ssh git URL')
  mkdirSync(root, { recursive: true })
  let dest = join(root, git.repoNameFromUrl(url))
  for (let n = 2; existsSync(dest); n++) dest = join(root, `${git.repoNameFromUrl(url)}-${n}`)
  if (gh_) await gh.cloneRepo(gh_, dest)
  else await git.clone(url, dest)
  return addRepo(dest)
}

/** The GitHub owner/name of each repo in Choo Choo, looked up once per path. */
const slugs = new Map<string, string>()
async function repoSlug(r: Repo): Promise<string | undefined> {
  if (!slugs.has(r.path)) slugs.set(r.path, (existsSync(r.path) && githubSlug(await originUrl(r.path).catch(() => ''))) || '')
  return slugs.get(r.path) || undefined
}

let myRepos: { at: number; list: Promise<Awaited<ReturnType<typeof gh.listMyRepos>>> } | null = null

/** Repos in Choo Choo and on GitHub that match a query, for a project's orchestrator. */
async function findRepos(groupId: string, query: string) {
  const s = store.get()
  const group = s.groups?.find((g) => g.id === groupId)
  const words = query.toLowerCase().split(/[\s,]+/).filter(Boolean)
  const hit = (...fields: (string | undefined)[]) => !words.length || words.some((w) => fields.some((f) => f?.toLowerCase().includes(w)))
  const local = await Promise.all(
    s.repos.map(async (r) => ({ name: r.name, path: r.path, github: await repoSlug(r), inProject: !!group?.repoIds.includes(r.id) }))
  )
  if (!myRepos || Date.now() - myRepos.at > 10 * 60_000) myRepos = { at: Date.now(), list: gh.listMyRepos() }
  const haveSlugs = new Set(local.map((l) => l.github?.toLowerCase()).filter(Boolean))
  let github: { nameWithOwner: string; description?: string; private?: boolean }[] = []
  try {
    github = (await myRepos.list)
      .filter((r) => !haveSlugs.has(r.nameWithOwner.toLowerCase()) && hit(r.nameWithOwner, r.description ?? undefined))
      .slice(0, 20)
      .map((r) => ({ nameWithOwner: r.nameWithOwner, description: r.description ?? undefined, private: r.private }))
  } catch {
    myRepos = null
  }
  return { local: local.filter((l) => hit(l.name, l.github)).slice(0, 30), github }
}

/** Adds a repo to a project: one in Choo Choo by name, path or owner/name, or (with clone) a GitHub repo it clones first. */
async function addRepoToProject(groupId: string, ref: string, opts: { clone: boolean }): Promise<Repo> {
  const s = store.get()
  const group = s.groups?.find((g) => g.id === groupId)
  if (!group) throw new Error('This project was deleted')
  const want = ref.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '')
  let repo = s.repos.find((r) => r.id === want || r.name === want || r.path === want) ?? s.repos.find((r) => r.name.toLowerCase() === want.toLowerCase())
  if (!repo) for (const r of s.repos) if ((await repoSlug(r))?.toLowerCase() === want.toLowerCase()) repo = r
  // A git repo inside one of the project's folders (a plugin repo in a shared folder), by path.
  if (!repo && isAbsolute(want) && (group.folders ?? []).some((f) => resolve(want) === resolve(f) || resolve(want).startsWith(resolve(f) + sep))) repo = await addRepo(want)
  if (!repo) {
    if (!opts.clone) throw new Error(`${ref} isn't in Choo Choo yet. Ask the person to clone it with clone_repo.`)
    if (!/^[\w.-]+\/[\w.-]+$/.test(want)) throw new Error('Pass the GitHub repo as owner/name.')
    repo = await cloneAndAdd(want)
  }
  if (!group.repoIds.includes(repo.id)) group.repoIds.push(repo.id)
  // The project's chats can read it from their next turn.
  const orch = s.workspaces.find((w) => w.orchestrator && w.groupId === groupId)
  if (orch && orch.repoId !== repo.id)
    for (const c of s.chats.filter((c) => c.workspaceId === orch.id)) c.additionalDirectories = [...new Set([...(c.additionalDirectories ?? []), repo.path])]
  store.save()
  send('state:changed')
  return repo
}

/** The project an orchestrator workspace belongs to. */
function groupOf(ws: Workspace): RepoGroup | undefined {
  return ws.groupId ? store.get().groups?.find((g) => g.id === ws.groupId) : undefined
}

const orchestratorHost: orchestrator.Host = {
  changed: () => send('state:changed'),
  modelFor: (role: ModelRole, groupId?: string) => pickFor(role, store.get().settings, groupId ? store.get().groups?.find((g) => g.id === groupId) : undefined),
  findRepos: (groupId, query) => findRepos(groupId, query),
  addRepoToProject,
  createWorkspace: async (repoId, source, folders) => {
    const r = await createWorkspace(repoId, source, folders ?? [])
    send('state:changed')
    return r
  },
  sendToChat: (chat, text) => sendToChat(chat, text),
  stopChat: (id) => agent.stop(id, { by: 'the orchestrator' }),
  archiveWorkspace: async (id) => {
    await archiveWorkspace(id)
    send('state:changed')
  },
  pendingChatIds: () => new Set(agent.pendingPermissions().map((p) => p.chatId)),
  runInCloud: async (chat, ws, task) => {
    await cloud.runInCloud(chat, ws, task, agentEnv(ws, chat), emitChat, cloudOut)
    send('state:changed')
  },
  sendToCloud: (chat, ws, text) => cloud.sendToCloud(chat, ws, text, agentEnv(ws, chat), emitChat),
  prStatus: async (ws) => {
    await catchUpBranch(ws)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    await followPr(ws, pr)
    return { pr, checks: pr ? await gh.checks(ws.path, prRef(ws)).catch(() => []) : [] }
  }
}

stack.init({
  save: () => store.save(),
  changed: (wsId) => {
    send('stack:changed', wsId)
    send('state:changed')
  },
  sendToChat: (chat, text) => sendToChat(chat, text),
  isRunning: (id) => agent.isRunning(id),
  stopChat: (id) => void agent.stop(id),
  findChat: (id) => store.get().chats.find((c) => c.id === id),
  note: (chat, text) => {
    const item = { id: randomUUID(), kind: 'note' as const, text, ts: Date.now() }
    store.upsertItem(chat.id, item)
    emitChat(chat.id, { item })
  },
  defaultBranch: (ws) => store.get().repos.find((r) => r.id === ws.repoId)?.defaultBranch ?? ws.baseRef.replace(/^origin\//, ''),
  ignoredCommenters: (ws) => store.get().repos.find((r) => r.id === ws.repoId)?.ignoredCommenters
})

/**
 * Asks the person before the Claude Duet dispatcher acts (Settings › Integrations › Claude Duet ›
 * Ask me first). No answer within 10 minutes counts as no.
 */
async function approveDuet(a: DuetAction): Promise<boolean> {
  if (Notification.isSupported()) new Notification({ title: 'Claude Duet is waiting for you', body: a.title }).show()
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), 10 * 60_000)
  try {
    const opts = { type: 'question' as const, buttons: ['Allow', 'Deny'], defaultId: 0, cancelId: 1, title: 'Claude Duet', message: a.title, detail: a.detail, signal: ac.signal }
    const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts)
    return !ac.signal.aborted && r.response === 0
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

const duetHost = makeDuetHost({
  createWorkspace: (repoId) => createWorkspace(repoId),
  sendToChat: (chat, text) => sendToChat(chat, text),
  sendFromPerson: (chat, text) => sendFromPerson(chat, text, []),
  openProject: (groupId) => openGroupOrchestrator(groupId),
  pendingChatIds: () => new Set(agent.pendingPermissions().map((p) => p.chatId)),
  approve: approveDuet,
  started: (ws, task) => {
    if (!store.get().settings.notifications || !Notification.isSupported()) return
    const n = new Notification({ title: 'Claude Duet started a workspace', body: `${ws.title}: ${task.split('\n')[0].slice(0, 120)}` })
    n.on('click', () => {
      win?.show()
      win?.focus()
    })
    n.show()
  },
  changed: () => send('state:changed')
})

/** Lets other apps on this computer use the dispatcher's tools, or stops that, to match Settings. See main/outsideApps.ts. */
async function applyOutsideApps(o: { reset?: boolean } = {}) {
  const d = normalizeDuet(store.get().settings.duet)
  try {
    await localMcp.setOutsideApps(d.outsideApps ? outsideToolset(duetHost) : null, o)
    outsideHttpError = ''
    await localMcp.setHttp(d.outsideApps && d.outsideHttp ? { port: d.outsideHttpPort, label: d.machineLabel || hostname() } : null)
  } catch (e) {
    outsideHttpError = `Couldn't listen on port ${d.outsideHttpPort}: ${(e as Error).message}`
    console.error('Other apps:', e)
  }
  send('state:changed')
}
let outsideHttpError = ''

/** What another app pastes into its MCP config, or null while the switch is off. */
function outsideAppsConfig() {
  const d = normalizeDuet(store.get().settings.duet)
  if (!d.outsideApps) return null
  const port = localMcp.httpPortNow()
  return {
    socket: outsideAppConfig({ launcher: localMcp.launcherPath(), tokenFile: localMcp.outsideTokenFile() }),
    ...(d.outsideHttp && port && localMcp.outsideTokenNow() ? { http: outsideHttpConfig({ port, token: localMcp.outsideTokenNow() }) } : {}),
    ...(d.outsideHttp && outsideHttpError ? { httpError: outsideHttpError } : {}),
    label: d.machineLabel || hostname()
  }
}

/** Starts or stops the Claude Duet dispatcher to match Settings. See main/duet.ts. */
function applyDuet() {
  void applyOutsideApps()
  return duet.apply(normalizeDuet(store.get().settings.duet).enabled, () => ({
    dir: join(app.getPath('userData'), 'duet-dispatcher'),
    // The bridge runs on Choo Choo's own Electron, as plain Node.
    node: process.execPath,
    nodeEnv: { ELECTRON_RUN_AS_NODE: '1' },
    version: app.getVersion(),
    host: duetHost,
    launch: () => normalizeDuet(store.get().settings.duet),
    onData: (i, d) => send('pty:data', i, d),
    onExit: (i, c) => send('pty:exit', i, c),
    changed: () => send('state:changed')
  }))
}

/** What add-on views may ask the app to do; see addonApi.ts for the permission checks in front of it. */
const addonDeps: addonHost.Deps = {
  host: {
    repos: () => store.get().repos,
    workspaces: () => store.get().workspaces,
    groups: () => store.get().groups ?? [],
    chats: () => store.get().chats,
    chatItems: (id) => store.chatItems(id),
    pendingChatIds: () => new Set(agent.pendingPermissions().map((p) => p.chatId)),
    createWorkspace: (repoId, source) => createWorkspace(repoId, source),
    sendToChat: (chat, text) => sendToChat(chat, text),
    stopChat: (id) => agent.stop(id),
    workspaceModel: (groupId) => pickFor('workspace', store.get().settings, store.get().groups?.find((g) => g.id === groupId)),
    handoffReports: () => store.get().settings.usageSavings !== false,
    // Not 'person': that would make the app wait for work newer than this before resolving the thread again.
    reopenThread: (thread) => void setThreadResolved(thread, false, 'auto'),
    projectsOn: () => !!store.get().settings.experimentalProjects,
    createThread: async (projectId, title) => newThread((await openGroupOrchestrator(projectId)).workspace, title),
    sendFromPerson: (chat, text) => void sendFromPerson(chat, text, []),
    prStatus: orchestratorHost.prStatus,
    prByNumber: async (repo, number) => {
      const pr = await gh.prForBranch(repo.path, String(number))
      return { pr, checks: pr ? await gh.checks(repo.path, String(number)).catch(() => []) : [] }
    },
    notify: (title, body, workspaceId) => {
      if (!store.get().settings.notifications || !Notification.isSupported()) return
      const n = new Notification({ title, body })
      n.on('click', () => {
        win?.show()
        win?.focus()
        if (workspaceId) addonDeps.host.openWorkspace(workspaceId)
      })
      n.show()
    },
    openArtifact: (url, beside) => {
      win?.show()
      send('artifact:open', url, beside)
    },
    openWorkspace: (workspaceId, beside) => {
      const chat = store.get().chats.find((c) => c.workspaceId === workspaceId && !c.review) ?? store.get().chats.find((c) => c.workspaceId === workspaceId)
      if (chat) send('navigate', workspaceId, chat.id, beside)
    },
    openThread: (thread, beside) => send('navigate', thread.workspaceId, thread.id, beside),
    saved: () => {
      store.save()
      send('state:changed')
    }
  },
  env: () => {
    const key = store.get().settings.anthropicApiKey.trim()
    return key ? { ANTHROPIC_API_KEY: key } : ({} as Record<string, string>)
  },
  send,
  inspectViews: () => win?.webContents.openDevTools({ mode: 'detach' })
}

function orchestratorChat(ws: Workspace, title: string): Chat {
  const s = store.get()
  let chat = s.chats.find((c) => c.workspaceId === ws.id && !c.thread)
  if (!chat) {
    chat = newChat(ws.id)
    chat.title = title
    chat.model = orchestratorModel(chat.model, store.get().settings)
    // A project's chat starts on its role's model.
    if (ws.groupId) Object.assign(chat, pickFor('router', store.get().settings, groupOf(ws)), { rolePicked: true })
  }
  return chat
}

function newOrchestratorWorkspace(repo: Repo, title: string, groupId?: string): Workspace {
  const ws: Workspace = {
    id: randomUUID(),
    repoId: repo.id,
    name: 'orchestrator',
    branch: repo.defaultBranch,
    baseRef: repo.defaultBranch,
    path: repo.path,
    title,
    named: true,
    orchestrator: true,
    ...(groupId ? { groupId } : {}),
    createdAt: Date.now()
  }
  store.get().workspaces.push(ws)
  return ws
}

async function openOrchestrator(repoId: string) {
  const s = store.get()
  const repo = s.repos.find((r) => r.id === repoId)
  if (!repo) throw new Error('Unknown repo')
  const ws = s.workspaces.find((w) => w.repoId === repoId && w.orchestrator && !w.groupId) ?? newOrchestratorWorkspace(repo, 'Orchestrator')
  ws.archived = false
  const chat = orchestratorChat(ws, 'Orchestrator')
  store.save()
  return { workspace: ws, chat }
}

/** A project group's orchestrator runs in its first repo's checkout and can read the others. */
async function openGroupOrchestrator(groupId: string) {
  const s = store.get()
  const group = s.groups?.find((g) => g.id === groupId)
  if (!group) throw new Error('Unknown project group')
  const repos = orchestrator.groupScope(group, s.repos).repos
  if (!repos.length) throw new Error('Add a repository to this project group first')
  const ws = s.workspaces.find((w) => w.orchestrator && w.groupId === groupId) ?? newOrchestratorWorkspace(repos[0], group.name, groupId)
  ws.repoId = repos[0].id
  ws.path = repos[0].path
  ws.branch = ws.baseRef = repos[0].defaultBranch
  ws.title = group.name
  ws.archived = false
  const chat = orchestratorChat(ws, 'Orchestrator')
  chat.additionalDirectories = repos.slice(1).map((r) => r.path)
  store.save()
  return { workspace: ws, chat }
}

async function deleteGroup(groupId: string) {
  const s = store.get()
  for (const ws of s.workspaces.filter((w) => w.orchestrator && w.groupId === groupId)) {
    for (const c of s.chats.filter((c) => c.workspaceId === ws.id)) await agent.stop(c.id)
    ws.archived = true
    ws.archivedAt = Date.now()
  }
  s.groups = (s.groups ?? []).filter((g) => g.id !== groupId)
  store.save()
  send('state:changed')
}

/**
 * An automation's chat: a thread on its project's orchestrator, or a chat on its repo's
 * orchestrator. The orchestrator is opened first, so its own chat stays the first one.
 */
async function automationChat(a: Automation): Promise<Chat> {
  const { workspace } = a.target.kind === 'project' ? await openGroupOrchestrator(a.target.groupId) : await openOrchestrator(a.target.repoId)
  let chat = store.get().chats.find((c) => c.workspaceId === workspace.id && c.automationId === a.id)
  if (!chat) {
    chat = a.target.kind === 'project' ? newThread(workspace, a.name) : newChat(workspace.id)
    chat.automationId = a.id
    chat.model = orchestratorModel(chat.model, store.get().settings)
  }
  chat.title = a.name
  store.save()
  send('state:changed')
  return chat
}

let viewer: string | undefined
async function viewerLogin(): Promise<string | undefined> {
  return (viewer ??= await gh.viewerLogin().catch(() => undefined))
}

/**
 * An automation's "Open a workspace and start work": a workspace on the PR (one per PR; an open one
 * is reused), listed under the rule's project, whose agent gets the task. Review it runs the Review
 * tab's Draft review comments in a review chat, so the drafts land in the Review tab to check and post.
 */
async function automationWorkspace(a: Automation, repoId: string, item: PrEvent, action: Extract<AutomationAction, { kind: 'open_workspace' }>): Promise<Workspace> {
  const { workspace, chat } = await createWorkspace(repoId, item.isPr ? { kind: 'pr', number: item.number } : undefined, [], { reuse: true })
  const group = a.target.kind === 'project' ? store.get().groups?.find((g) => g.id === (a.target as { groupId: string }).groupId) : undefined
  // Listed under the project; not "orchestrated", so finishing doesn't wake a project chat.
  if (group) workspace.orchestratorId ??= group.id
  const settings = store.get().settings
  if (action.task === 'review') {
    const rc = newChat(workspace.id)
    const memory = normalizeReviewSettings(settings.reviews).useMemory ? memoryForReview(reviewMem.reviewMemory(workspace, store.get())) : ''
    Object.assign(rc, { title: 'Review', review: true, reviewKind: 'code' }, settings.extras.agents.reviewer ? { model: 'opus' } : {})
    sendToChat(rc, REVIEW_PROMPT(diffBase(workspace), !!settings.extras.agents.reviewer, memory))
  } else {
    const target = agent.isRunning(chat.id) ? newChat(workspace.id) : chat
    if (!target.rolePicked) Object.assign(target, pickFor('workspace', settings, group), { rolePicked: true })
    sendToChat(target, workspaceTask(action, item, a.name))
  }
  store.save()
  send('state:changed')
  return workspace
}

/** The orchestrator that started a workspace: its project group's, or its repo's. */
function orchestratorOf(ws: Workspace): Workspace | undefined {
  const all = store.get().workspaces.filter((w) => w.orchestrator && !w.archived)
  if (ws.orchestratorId) {
    const o = all.find((w) => (w.groupId ? w.groupId === ws.orchestratorId : w.repoId === ws.orchestratorId))
    if (o) return o
  }
  return all.find((w) => w.repoId === ws.repoId && !w.groupId)
}

/**
 * Automatic updates: when workspaces an orchestrator started finish, wake it (once its own turn is
 * over) so it checks them and reports back. Capped per stretch without a message from the person,
 * so two agents can't keep each other going forever.
 */
const MAX_AUTO_WAKES = 8
const autoWakes = new Map<string, number>()
const finished = new Map<string, Map<string, { title: string; id: string; state: 'finished' | 'error'; at: number }>>()
const wakeTimers = new Map<string, ReturnType<typeof setTimeout>>()

function noteForOrchestrator(chat: Chat) {
  const ws = store.get().workspaces.find((w) => w.id === chat.workspaceId)
  if (!ws?.orchestrated || ws.orchestrator) return
  const orch = orchestratorOf(ws)
  // A project workspace reports to the thread that started it.
  const orchChat = orch && updateTarget(ws, store.get().chats, orch.id)
  if (!orchChat) return
  const list = finished.get(orchChat.id) ?? new Map()
  list.set(ws.id, { title: ws.title, id: ws.id, state: chat.status === 'error' ? 'error' : 'finished', at: Date.now() })
  finished.set(orchChat.id, list)
  scheduleWake(orchChat.id)
}

/** Waits a few seconds so workspaces that finish together go out as one update. */
function scheduleWake(orchChatId: string) {
  clearTimeout(wakeTimers.get(orchChatId))
  wakeTimers.set(
    orchChatId,
    setTimeout(() => {
      wakeTimers.delete(orchChatId)
      wakeOrchestrator(orchChatId)
    }, 4000)
  )
}

function wakeOrchestrator(orchChatId: string) {
  const orchChat = store.get().chats.find((c) => c.id === orchChatId)
  const list = finished.get(orchChatId)
  if (!orchChat || !list?.size) return
  // Busy: it may be waiting on these already. Try again when its turn ends.
  if (agent.isRunning(orchChat.id)) return
  // The person stopped it: leave it stopped until they write again, and just list what finished.
  const held = agent.wasStopped(orchChat.id)
  // Skip what the orchestrator already looked at after it finished.
  const fresh = [...list.values()].filter((d) => orchestrator.seenAt(d.id) < d.at)
  if (!fresh.length) {
    finished.delete(orchChatId)
    return
  }
  // Usage savings: one update for the batch, once the rest of this chat's running workspaces finish.
  if (store.get().settings.usageSavings !== false && !held) {
    const pending = new Set(agent.pendingPermissions().map((p) => p.chatId))
    const st = store.get()
    const othersRunning = st.workspaces.filter((w) => {
      if (w.archived || !w.orchestrated || w.orchestrator || list.has(w.id)) return false
      const orch = orchestratorOf(w)
      if (!orch || updateTarget(w, st.chats, orch.id)?.id !== orchChatId) return false
      const chats = st.chats.filter((c) => c.workspaceId === w.id)
      return chats.some((c) => c.status === 'running') && !chats.some((c) => pending.has(c.id))
    }).length
    const wait = holdUpdate({ finished: fresh, othersRunning, now: Date.now() })
    if (wait.hold) {
      clearTimeout(wakeTimers.get(orchChatId))
      wakeTimers.set(
        orchChatId,
        setTimeout(() => {
          wakeTimers.delete(orchChatId)
          wakeOrchestrator(orchChatId)
        }, wait.recheckInMs)
      )
      return
    }
  }
  finished.delete(orchChatId)
  const wakes = autoWakes.get(orchChatId) ?? 0
  if (store.get().settings.orchestratorAutoUpdates && wakes < MAX_AUTO_WAKES && !orchChat.remote && !held) {
    autoWakes.set(orchChatId, wakes + 1)
    try {
      sendToChat(orchChat, orchestrator.autoUpdatePrompt(fresh))
      return
    } catch {
      /* fall through to a note */
    }
  }
  const names = fresh.map((d) => `${d.title} ${d.state === 'error' ? 'hit an error' : 'finished'}`).join('; ')
  const paused = store.get().settings.orchestratorAutoUpdates && wakes >= MAX_AUTO_WAKES ? ' (automatic updates paused until you send a message)' : ''
  const item = { id: randomUUID(), kind: 'note' as const, text: `${names}. Ask me to check on it${paused}.`, ts: Date.now() }
  store.upsertItem(orchChat.id, item)
  orchChat.unread = true
  store.save()
  emitChat(orchChat.id, { item, chat: orchChat })
}

function onChatDone(chat: Chat) {
  const stopped = agent.wasStopped(chat.id)
  // Stopped: what waited for this turn goes back in the message box instead of starting a new one.
  const waiting = stopped ? afterTurn.get(chat.id) ?? [] : []
  if (stopped) afterTurn.delete(chat.id)
  if (waiting.length) {
    emitChat(chat.id, { draft: waiting.map((w) => w.text).join('\n\n') })
    const note: ChatItem = { id: randomUUID(), kind: 'note', text: `${waiting.length === 1 ? 'Your waiting message is' : 'Your waiting messages are'} back in the message box.`, ts: Date.now() }
    store.upsertItem(chat.id, note)
    emitChat(chat.id, { item: note })
  }
  const next = afterTurn.get(chat.id)?.shift()
  if (next) {
    // Let the finished turn wind down (the advisor may still run) before sending what waited.
    setTimeout(() => {
      try {
        sendFromPerson(chat, next.text, next.images)
      } catch (e) {
        emitChat(chat.id, { item: { id: randomUUID(), kind: 'error', text: (e as Error).message, ts: Date.now() } })
      }
    }, 0)
  }
  notifyDone(chat)
  automations.onTurnDone(chat)
  continueWork.onTurnDone(chat)
  // A stopped workspace doesn't wake its orchestrator, and a stopped orchestrator isn't woken right back up.
  if (!stopped) noteForOrchestrator(chat)
  if (finished.has(chat.id) && !stopped) scheduleWake(chat.id)
  const ws = store.get().workspaces.find((w) => w.id === chat.workspaceId)
  if (ws) autoSync(ws)
  if (ws) void catchUpBranch(ws)
  if (ws) (stopped ? stack.onTurnStopped(ws, chat) : stack.onTurnDone(ws, chat))
  if (chat.thread) void checkThreadResolve(chat.id)
}

/**
 * Plays the train sound picked for this kind of alert (Settings › General), whether or not notifications are
 * on; the window skips it when you're already looking at the workspace. Returns whether the notification
 * should be silent: anything but the system sound replaces the notification's own.
 */
function alertSoundFor(chat: Chat, kind: AlertKind): boolean {
  const sound = alertSound(store.get().settings, kind)
  if (isTrainSound(sound)) send('alert:sound', sound, chat.workspaceId)
  return sound !== 'system'
}

function notifyDone(chat: Chat) {
  const silent = alertSoundFor(chat, 'done')
  if (!store.get().settings.notifications || win?.isFocused() || !Notification.isSupported()) return
  const ws = store.get().workspaces.find((w) => w.id === chat.workspaceId)
  const n = new Notification({
    silent,
    title: ws?.title ?? 'Choo Choo',
    body: chat.paused ? continueWork.pauseText(chat) : chat.status === 'error' ? 'The agent hit an error' : 'The agent finished and is waiting for you'
  })
  n.on('click', () => {
    win?.show()
    win?.focus()
    send('navigate', chat.workspaceId, chat.id)
  })
  n.show()
}

function notifyAsk(chat: Chat, req: { toolName: string }) {
  const silent = alertSoundFor(chat, 'ask')
  if (!store.get().settings.notifications || win?.isFocused() || !Notification.isSupported()) return
  const ws = store.get().workspaces.find((w) => w.id === chat.workspaceId)
  const n = new Notification({ silent, title: ws?.title ?? 'Choo Choo', body: req.toolName === 'AskUserQuestion' ? 'The agent has a question for you' : `The agent wants to use ${req.toolName}` })
  n.on('click', () => {
    win?.show()
    win?.focus()
    send('navigate', chat.workspaceId, chat.id)
  })
  n.show()
}

/** Resolves a path inside the workspace, refusing anything that escapes it. */
function insideWorkspace(ws: Workspace, rel: string): string {
  const abs = resolve(ws.path, rel)
  const r = relative(ws.path, abs)
  if (r.startsWith('..') || isAbsolute(r)) throw new Error('Path is outside the workspace')
  return abs
}

function readPreview(ws: Workspace, rel: string): FilePreview {
  const abs = insideWorkspace(ws, rel)
  // Open once and size-check and read the same file, so it can't be swapped between the check and the read.
  let fd: number
  try {
    fd = openSync(abs, 'r')
  } catch {
    return { path: rel, content: null, reason: 'File not found' }
  }
  try {
    if (fstatSync(fd).size > 1024 * 1024) return { path: rel, content: null, reason: 'File is larger than 1 MB' }
    const buf = readFileSync(fd)
    if (buf.subarray(0, 8000).includes(0)) return { path: rel, content: null, reason: 'Binary file' }
    return { path: rel, content: buf.toString('utf8') }
  } finally {
    closeSync(fd)
  }
}

function imageSide(file: string, buf: Buffer | null): ImageSide | null {
  if (!buf) return null
  if (buf.length > MAX_IMAGE_BYTES) return { bytes: buf.length, reason: `Larger than ${MAX_IMAGE_BYTES / 1024 / 1024} MB` }
  return { url: `data:${imageMime(file)};base64,${buf.toString('base64')}`, bytes: buf.length }
}

const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])

function artifacts(ws: Workspace): Artifact[] {
  const seen = new Map<string, Artifact>()
  for (const c of store.get().chats.filter((c) => c.workspaceId === ws.id)) {
    for (const it of store.chatItems(c.id)) {
      if (it.kind !== 'tool' || !WRITE_TOOLS.has(it.name) || it.isError) continue
      const fp = (it.input as { file_path?: string; notebook_path?: string })?.file_path ?? (it.input as { notebook_path?: string })?.notebook_path
      if (!fp) continue
      const rel = isAbsolute(fp) ? relative(ws.path, fp) : fp
      seen.set(rel, { path: rel, tool: it.name, ts: it.ts })
    }
  }
  return [...seen.values()].sort((a, b) => b.ts - a.ts)
}

async function archiveWorkspace(id: string) {
  const ws = findWs(id)
  for (const c of store.get().chats.filter((c) => c.workspaceId === id)) {
    await agent.stop(c.id)
    await remote.bringBack(c, ws, emitChat)
    await desktop.bringBackFromDesktop(c, ws, emitChat)
  }
  if (archiveKeepsFolder(ws)) {
    // Lives in the main checkout (orchestrator, in-place workspace): never remove that.
    ws.archived = true
    ws.archivedAt = Date.now()
    return store.save()
  }
  const repo = store.get().repos.find((r) => r.id === ws.repoId)
  terminalRun.abandon(`${id}:`)
  pty.killPrefix(`${id}:`)
  const archiveCmd = scriptsFor(ws).archive
  if (archiveCmd) {
    const { execFile } = await import('node:child_process')
    const sh = scriptShell(archiveCmd)
    await new Promise<void>((resolve) =>
      execFile(sh.file, sh.args, { cwd: ws.path, env: { ...process.env, ...scriptEnv(), ...workspaceEnv(ws) }, timeout: 120_000, windowsHide: true }, () => resolve())
    )
  }
  if (repo) await archive.stashWorktree(ws)
  ws.archived = true
  ws.archivedAt = Date.now()
  store.save()
  void checkThreadResolve(ws.threadId)
}

/** Folders a workspace occupies on disk (never the main checkout, which an orchestrator uses). */
function workspaceFolders(ws: Workspace, repo: Repo | undefined): string[] {
  return [ws.path, ws.archivePath].filter((p): p is string => !!p && p !== repo?.path && existsSync(p))
}

/** Removes a worktree folder through git when it can, then deletes whatever is left. Refuses the repo itself. */
async function deleteFolder(repoPath: string, path: string) {
  if (resolve(path) === resolve(repoPath)) return
  if (existsSync(repoPath)) await git.removeWorktree(repoPath, path)
  rmSync(path, { recursive: true, force: true })
}

async function stopWorkspace(ws: Workspace) {
  for (const c of store.get().chats.filter((c) => c.workspaceId === ws.id)) await agent.stop(c.id)
  terminalRun.abandon(`${ws.id}:`)
  pty.killPrefix(`${ws.id}:`)
}

async function deleteWorkspace(id: string) {
  const ws = findWs(id)
  const repo = store.get().repos.find((r) => r.id === ws.repoId)
  await stopWorkspace(ws)
  for (const p of workspaceFolders(ws, repo)) await deleteFolder(repo?.path ?? '', p)
  if (repo && store.get().settings.archiveDeleteBranches) await archive.deleteBranchIfDone(repo.path, ws)
  archive.forgetWorkspace(ws)
  store.save()
  send('state:changed')
}

async function removeProject(id: string, opts: { deleteFiles: boolean }) {
  const s = store.get()
  const repo = s.repos.find((r) => r.id === id)
  if (!repo) return
  const wss = s.workspaces.filter((w) => w.repoId === id)
  const kept: string[] = []
  for (const ws of wss) {
    await stopWorkspace(ws)
    const folders = workspaceFolders(ws, repo)
    if (opts.deleteFiles) for (const p of folders) await deleteFolder(repo.path, p)
    else kept.push(...folders)
    archive.forgetWorkspace(ws)
  }
  if (kept.length) s.leftovers = [...(s.leftovers ?? []), { id: randomUUID(), repoName: repo.name, repoPath: repo.path, paths: kept, removedAt: Date.now() }]
  s.repos = s.repos.filter((r) => r.id !== id)
  for (const g of s.groups ?? []) g.repoIds = g.repoIds.filter((r) => r !== id)
  store.save()
  send('state:changed')
}

/** Env for agents: workspace vars, optional provider API keys, and OpenTelemetry export if it's on. */
function agentEnv(ws: Workspace, chat?: Chat): Record<string, string> {
  const s = store.get()
  const settings = s.settings
  // agentShellEnv: on Windows, where Claude Code finds Git Bash when it isn't on PATH. Empty elsewhere.
  const env = { ...agentShellEnv(), ...workspaceEnv(ws), ...telemetryEnv(settings.telemetry, telemetryTags(ws, chat, s)) }
  const anthropicKey = settings.anthropicApiKey.trim()
  if (anthropicKey) env.ANTHROPIC_API_KEY = anthropicKey
  const geminiKey = settings.geminiApiKey?.trim()
  if (geminiKey) env.GEMINI_API_KEY = geminiKey
  const openaiKey = settings.openaiApiKey?.trim()
  if (openaiKey) env.OPENAI_API_KEY = openaiKey
  return env
}

/** A workspace terminal's env: the workspace's, plus where Run in terminal writes its scripts. */
const terminalEnv = (ws: Workspace) => ({ ...workspaceEnv(ws), [RUNS_ENV]: terminalRun.runDir() })

function registerIpc() {
  terminalRun.init({
    async ensureTerminal(id, wsId) {
      const fresh = !pty.isAlive(id)
      if (fresh) {
        const ws = findWs(wsId)
        pty.create(id, ws.path, terminalEnv(ws), (i, d) => send('pty:data', i, d), (i, c) => send('pty:exit', i, c))
      }
      // Let the shell start and print its prompt (the view may have just started it); rc files can drop typeahead sent before that.
      await pty.whenReady(id)
      if (fresh || Date.now() - pty.startedAt(id) < 2000) await new Promise((r) => setTimeout(r, 400))
    },
    write: (id, d) => pty.write(id, d),
    shellPath: (id) => pty.shellOf(id),
    lastLine: (id) => pty.lastLine(id),
    sendResult: (chatId, text) => void Promise.resolve(sendFromPerson(findChat(chatId), text, [], 'queue')).catch((e) => console.error('[run in terminal]', e)),
    changed: (run) => send('terminal:run', run)
  })
  pty.setTap({ data: terminalRun.onData, closed: terminalRun.onClosed })
  const h = (ch: string, fn: (...a: any[]) => unknown) => ipcMain.handle(ch, (_e, ...a) => fn(...a))

  h('state:get', () => {
    const s = store.get()
    // Drop recent folders that were deleted since.
    if (s.recentPaths?.some((p) => !existsSync(p))) s.recentPaths = s.recentPaths.filter((p) => existsSync(p))
    return s
  })
  h('repo:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], message: 'Choose a git repository' })
    if (r.canceled || !r.filePaths[0]) return null
    return addRepo(r.filePaths[0])
  })
  h('repo:add', (p: string) => addRepo(p))
  h('repo:remove', (id: string) => removeProject(id, { deleteFiles: false }))
  h('repo:removeProject', (id: string, opts: { deleteFiles: boolean }) => removeProject(id, opts))
  h('ws:delete', (id: string) => deleteWorkspace(id))
  h('leftover:delete', async (id: string) => {
    const s = store.get()
    const l = s.leftovers?.find((x) => x.id === id)
    if (!l) return
    for (const p of l.paths) await deleteFolder(l.repoPath, p)
    s.leftovers = s.leftovers!.filter((x) => x.id !== id)
    store.save()
  })
  h('repo:reorder', (ids: string[]) => {
    const s = store.get()
    s.repos = orderByIds(s.repos, ids)
    store.save()
  })
  h('group:reorder', (ids: string[]) => {
    const s = store.get()
    s.groups = orderByIds(s.groups ?? [], Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [])
    store.save()
    send('state:changed')
  })
  h('repo:hidden', (id: string, hidden: boolean) => {
    const r = store.get().repos.find((x) => x.id === id)
    if (r) r.hidden = hidden
    store.save()
    // Add-ons don't see hidden repos.
    send('state:changed')
  })
  h('repo:prompt', (id: string, prompt: PromptCustom | undefined) => {
    const r = store.get().repos.find((x) => x.id === id)
    if (r) r.systemPrompt = prompt?.text.trim() ? prompt : undefined
    store.save()
  })
  h('repo:ignoredCommenters', (id: string, logins: string[]) => {
    const r = store.get().repos.find((x) => x.id === id)
    if (!r) return
    const list = Array.isArray(logins) ? [...new Set(logins.filter((x) => typeof x === 'string').map((x) => x.trim()).filter(Boolean))] : []
    r.ignoredCommenters = list.length ? list : undefined
    store.save()
  })
  h('repo:workspaceMode', (id: string, mode: 'worktree' | 'in-place') => {
    const r = store.get().repos.find((x) => x.id === id)
    if (!r) return
    r.workspaceMode = mode === 'in-place' ? 'in-place' : undefined
    store.save()
    send('state:changed')
  })
  h('repo:base', (id: string, branch: string) => {
    const r = store.get().repos.find((x) => x.id === id)
    if (r && branch.trim()) r.defaultBranch = branch.trim()
    store.save()
    send('state:changed')
  })
  h('ws:create', (repoId: string, source?: WorkspaceSource, folders?: string[], o?: { reuse?: boolean }) => createWorkspace(repoId, source, folders, { reuse: !!o?.reuse }))
  h('files:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openFile', 'multiSelections'], message: 'Give the agent these files' })
    return r.canceled ? [] : r.filePaths
  })
  registerIntegrationsIpc(() => send('state:changed'))
  h('ws:sources', (repoId: string, kind: WorkspaceSource['kind'], query: string) => listSources(repoId, kind, query))
  h('ws:archive', (id: string) => archiveWorkspace(id))
  h('ws:orchestrator', (repoId: string) => openOrchestrator(repoId))
  h('group:orchestrator', (groupId: string) => openGroupOrchestrator(groupId))
  h('group:save', (g: { id?: string; name: string; repoIds: string[]; icon?: string; color?: string; models?: unknown; folders?: unknown }) => projectEdits.saveGroup(projectDeps, g))
  h('group:delete', (groupId: string) => deleteGroup(groupId))
  h('automation:save', (a: Parameters<typeof automations.save>[0]) => automations.save(a))
  h('automation:enable', (id: string, on: boolean) => automations.setEnabled(id, on))
  h('automation:delete', (id: string) => automations.remove(id))
  h('automation:run', (id: string) => automations.runNow(id))
  h('automation:test', (a: Parameters<typeof automations.test>[0]) => automations.test(a))
  h('continue:add', (chatId: string, prompt: string, top?: boolean) => void continueWork.add(chatId, prompt, { top }))
  h('continue:move', (id: string, to: number) => continueWork.move(id, to))
  h('continue:edit', (id: string, prompt: string) => continueWork.edit(id, prompt))
  h('continue:remove', (id: string) => continueWork.remove(id))
  h('continue:run', (id: string) => continueWork.runNow(id))
  h('ws:restore', async (id: string) => {
    const ws = findWs(id)
    if (archiveKeepsFolder(ws)) {
      ws.archived = false
      return store.save()
    }
    const repo = store.get().repos.find((r) => r.id === ws.repoId)
    if (!repo) throw new Error('The repository for this workspace was removed')
    if (existsSync(ws.path)) throw new Error(`${ws.path} already exists`)
    if (!(await archive.unstashWorktree(ws))) {
      mkdirSync(join(ws.path, '..'), { recursive: true })
      await git.addWorktreeForBranch(repo.path, ws.path, ws.branch)
    }
    ws.archived = false
    store.save()
    runScript(ws, 'setup')
  })
  h('ws:preview', (id: string) => archive.preview(findWs(id)))
  h('ws:activity', () => archive.activity())
  h('home:chatActivity', () => archive.chatActivity())
  h('home:mentions', (force?: boolean) => {
    const settings = store.get().settings
    if (!settings.homeMentions) return { items: [], sources: [], at: Date.now() }
    const env: Record<string, string> = { ...agentShellEnv() }
    if (settings.anthropicApiKey.trim()) env.ANTHROPIC_API_KEY = settings.anthropicApiKey.trim()
    return mentions.mentions(env, !!force)
  })
  h('ws:grep', (id: string, q: string) => git.grep(findWs(id).path, q))
  h('archive:cleanup', () => archive.cleanupArchives())
  h('ws:rename', (id: string, title: string) => {
    const t = title.replace(/\s+/g, ' ').trim().slice(0, 80)
    if (!t) return
    const ws = findWs(id)
    ws.title = t
    // A name the person chose isn't replaced by the first-prompt naming.
    ws.named = true
    store.save()
    send('state:changed')
  })
  h('ws:regenerateName', async (id: string) => {
    const ws = findWs(id)
    const chats = store.get().chats.filter((c) => c.workspaceId === id).map((c) => store.chatItems(c.id))
    const title = await suggestTitleFromChats(chats)
    if (!title) throw new Error('Nothing to name this workspace from yet. Send a message first, or rename it yourself.')
    ws.title = title
    ws.named = true
    store.save()
    send('state:changed')
    return title
  })
  h('ws:reorder', (ids: string[]) => {
    const all = store.get().workspaces
    ids.forEach((id, i) => {
      const ws = all.find((w) => w.id === id)
      if (ws) ws.order = i
    })
    store.save()
  })
  h('chat:create', (wsId: string) => {
    const ws = findWs(wsId)
    // On a project's orchestrator a new chat is a new thread.
    return ws.orchestrator && ws.groupId && store.get().settings.experimentalProjects ? newThread(ws) : newChat(wsId)
  })
  h('chat:close', async (id: string) => {
    await agent.stop(id)
    continueWork.forgetChat(id)
    const closing = store.get().chats.find((c) => c.id === id)
    if (closing) {
      pty.kill(remote.phoneTerminalId(closing))
      pty.kill(cloud.cloudTerminalId(closing))
      pty.kill(desktop.desktopTerminalId(closing))
    }
    const s = store.get()
    s.chats = s.chats.filter((c) => c.id !== id)
    store.deleteChatItems(id)
    store.save()
    // Work a deleted thread owned has no thread now.
    if (closing?.thread) send('state:changed')
  })
  h('chat:items', (id: string) => store.chatItems(id))
  h('chat:usage', (id: string) => {
    const chat = findChat(id)
    if (!isClaudeModel(chat.model)) return { points: [], compactions: [], contextWindow: 0, empty: `Usage graphs are for Claude chats. ${PROVIDERS[providerOfModel(chat.model)].label} keeps its own transcript.` }
    // Claude Code reports a running total, so the last turn's cost covers the session.
    const last = [...store.chatItems(id)].reverse().find((x) => x.kind === 'result' && x.costUsd != null)
    return sessionUsage(chat.sdkSessionId, { contextWindow: chat.contextWindow, costUsd: last?.kind === 'result' ? last.costUsd : undefined })
  })
  h('chat:context', (id: string) => {
    const chat = findChat(id)
    return !isClaudeModel(chat.model) ? null : contextNow(chat.sdkSessionId, { contextWindow: chat.contextWindow })
  })
  h('chat:update', (id: string, patch: Partial<Chat>) => {
    const c = findChat(id)
    if (patch.model) {
      const change = onModelPicked(store.chatItems(id), c.model, patch.model, randomUUID(), Date.now())
      if (change && 'put' in change) {
        store.upsertItem(id, change.put)
        emitChat(id, { item: change.put })
      } else if (change) {
        // The renderer reloads the chat's items after a model change, so it drops this too.
        store.replaceItems(id, store.chatItems(id).filter((x) => x.id !== change.remove))
      }
      c.model = patch.model
    }
    if (patch.effort) c.effort = patch.effort
    if (patch.title) projectEdits.renameChat(projectDeps, c, patch.title)
    if (patch.unread !== undefined) c.unread = patch.unread
    if (patch.planMode !== undefined) c.planMode = patch.planMode
    if (patch.review !== undefined) c.review = patch.review
    if (patch.reviewKind) c.reviewKind = patch.reviewKind
    if (patch.advisor !== undefined) c.advisor = patch.advisor
    if (patch.advisorBlocker !== undefined) c.advisorBlocker = patch.advisorBlocker
    if (patch.permission) c.permission = patch.permission
    if (patch.fast !== undefined) c.fast = patch.fast || undefined
    if (patch.budgetUsd !== undefined) c.budgetUsd = Math.max(0, Number(patch.budgetUsd) || 0)
    if (patch.outputStyle !== undefined) c.outputStyle = patch.outputStyle || undefined
    store.save()
    // Reading a thread's last reply may be all that kept it from resolving.
    if (patch.unread === false && c.thread) void checkThreadResolve(c.id)
    return c
  })
  h('chat:regenerateName', async (id: string) => {
    const c = findChat(id)
    const title = await suggestTitleFromChats([store.chatItems(id)], c.thread ? 'thread' : 'workspace')
    if (!title) throw new Error('Nothing to name this thread from yet. Send a message first, or rename it yourself.')
    c.title = title
    store.save()
    send('state:changed')
    return title
  })
  h('chat:resolve', (id: string, resolved: boolean) => setThreadResolved(findChat(id), !!resolved, 'person'))
  h('chat:addFolder', async (id: string) => {
    const c = findChat(id)
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'multiSelections'], message: 'Give the agent access to folders' })
    if (!r.canceled) c.additionalDirectories = [...new Set([...(c.additionalDirectories ?? []), ...r.filePaths])]
    store.save()
    return c
  })
  h('chat:removeFolder', (id: string, dir: string) => {
    const c = findChat(id)
    c.additionalDirectories = (c.additionalDirectories ?? []).filter((d) => d !== dir)
    store.save()
    return c
  })
  h('ws:files', (id: string) => git.listFiles(findWs(id).path))
  h('ws:commands', (id: string) => listCommands(findWs(id).path, agent.reportedCommands.get(id)))
  h('scripts:get', (id: string) => scriptsFor(findWs(id)))
  h('scripts:run', (id: string, kind: 'setup' | 'run') => runScript(findWs(id), kind))
  ipcMain.on('scripts:stop', (_e, id: string, kind: string) => pty.kill(`${id}:${kind}`))
  h('scripts:running', (id: string, kind: string) => pty.isAlive(`${id}:${kind}`))
  h('pr:get', async (id: string) => {
    const ws = await wsForPr(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    await followPr(ws, pr)
    if (pr?.state === 'OPEN') pr.behindBy = await gh.prBehindBy(ws.path, pr)
    return pr
  })
  // For sidebar rows: no catching up on the branch and no compare call. The PR watch keeps the branch current.
  h('pr:state', async (id: string) => {
    const ws = findWs(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    await followPr(ws, pr)
    return pr
  })
  h('pr:comments', async (id: string) => {
    const ws = await wsForPr(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    return pr ? gh.prComments(ws.path, pr.number) : []
  })
  h('pr:review', async (id: string) => {
    const ws = await wsForPr(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    return pr ? { pr, info: await gh.prReview(ws.path, pr.number) } : null
  })
  const diffTarget = async (ws: Workspace, pr: PrInfo): Promise<PrDiffTarget> => {
    const [lines, head, status] = await Promise.all([
      gh.prDiffLines(ws.path, pr.number),
      git.git(ws.path, ['rev-parse', 'HEAD']).catch(() => ''),
      git.git(ws.path, ['status', '--porcelain', '-z']).catch(() => '')
    ])
    // -z: "XY path\0", with a second path after renames.
    const dirty = status.split('\0').filter((e) => e.length > 3).map((e) => e.slice(3))
    return { lines, headMatches: !!pr.headRefOid && head.trim() === pr.headRefOid, dirty, head: head.trim() || undefined }
  }
  h('pr:diffTarget', async (id: string) => {
    const ws = findWs(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    return pr ? diffTarget(ws, pr) : null
  })
  // The PR's author pushed: check, fast-forward, or (after a force-push) switch the worktree to the PR's head.
  h('pr:follow', async (id: string, how: 'check' | 'ff' | 'reset') => {
    const ws = await wsForPr(id)
    const refused = how !== 'check' ? inPlaceRefusal(ws, 'Updating to the PR\'s head') : null
    if (refused) throw new Error(refused)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    if (!pr || pr.state !== 'OPEN' || !pr.headRefOid) return null
    const r = await git.followPrHead(ws.path, pr.number, pr.headRefOid, how === 'reset' || how === 'ff' ? how : 'check')
    if (r.state === 'updated') send('pr:changed', ws.id)
    return r
  })
  h('pr:rangeDiffs', (id: string, from: string, to: string, files: string[]) => git.rangeDiffs(findWs(id).path, from, to, files))
  h('pr:changedSince', async (id: string, sha: string) => {
    const ws = findWs(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    return pr ? git.changedSince(ws.path, sha, pr.number) : null
  })
  // Since your review: what the author changed in the PR since `sha`, with the base branch's changes left out.
  h('pr:interdiff', async (id: string, sha: string) => {
    const ws = findWs(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    if (!pr) return null
    const to = (await git.git(ws.path, ['rev-parse', 'HEAD'])).trim()
    const ignore = activeGlobs(normalizeReviewSettings(store.get().settings.reviews))
    return interdiff.interdiff(ws.path, { from: sha, to, base: pr.baseRefName || 'main', prNumber: pr.number, ignore })
  })
  // GitHub's per-file Viewed ticks (Settings › Reviews › Sync "Viewed" ticks with GitHub).
  h('pr:viewed', async (id: string) => {
    const ws = findWs(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    return pr ? gh.prViewed(ws.path, pr.number) : null
  })
  h('pr:setViewed', (id: string, prId: string, path: string, viewed: boolean) => gh.setPrViewed(findWs(id).path, prId, path, viewed))
  h('pr:interdiffFile', async (id: string, sha: string, file: string) => {
    const ws = findWs(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    if (!pr) return ''
    const to = (await git.git(ws.path, ['rev-parse', 'HEAD'])).trim()
    return interdiff.interdiffFile(ws.path, { from: sha, to, base: pr.baseRefName || 'main', prNumber: pr.number, file })
  })
  h('pr:submitReview', async (id: string, drafts: ReviewDraft[], body: string, event: ReviewEvent) => {
    const ws = findWs(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    if (!pr) throw new Error('This workspace has no PR to review.')
    const r = await gh.submitReview(ws.path, pr.number, drafts, body, event, pr.headRefOid)
    send('pr:changed', ws.id)
    return r
  })
  // Review memory (docs/prd/review-memory.md): which memory an AI review reads, and lessons from the person's edits.
  h('review:memory', (id: string) => reviewMem.reviewMemory(findWs(id), store.get()))
  h('review:learn', async (id: string, changes: unknown, kept: number) => {
    const list = (Array.isArray(changes) ? changes : []).filter(
      (c): c is import('@shared/reviewLessons').DraftChange => !!c && typeof c === 'object' && typeof (c as { where?: unknown }).where === 'string' && typeof (c as { before?: unknown }).before === 'string' && ((c as { kind?: unknown }).kind === 'deleted' || ((c as { kind?: unknown }).kind === 'edited' && typeof (c as { after?: unknown }).after === 'string'))
    )
    for (const c of list) if (c.kind === 'edited' && !(Array.isArray(c.said) && c.said.every((t) => typeof t === 'string'))) delete c.said
    const r = await reviewMem.learnFromReview(findWs(id), store.get(), list, Number(kept) || 0)
    if (r.lessons.length) send('state:changed')
    return r
  })
  h('ws:setProject', (id: string, groupId: string | null, threadId?: string | null) => projectEdits.setWorkspaceProject(projectDeps, findWs(id), groupId, threadId))
  h('pr:replyThread', async (id: string, threadId: string, body: string) => {
    const ws = findWs(id)
    await gh.replyToThread(ws.path, threadId, body)
    send('pr:changed', ws.id)
  })
  h('pr:resolveThread', async (id: string, threadId: string) => {
    const ws = findWs(id)
    await gh.resolveThread(ws.path, threadId)
    send('pr:changed', ws.id)
  })
  h('pr:editComment', async (id: string, commentId: string, body: string) => {
    const ws = findWs(id)
    await gh.editReviewComment(ws.path, commentId, body)
    send('pr:changed', ws.id)
  })
  h('pr:deleteComment', async (id: string, commentId: string) => {
    const ws = findWs(id)
    await gh.deleteReviewComment(ws.path, commentId)
    send('pr:changed', ws.id)
  })
  h('stack:status', (id: string) => stack.status(findWs(id)))
  h('stack:addLayer', (id: string) => {
    const ws = findWs(id)
    const refused = inPlaceRefusal(ws, 'Stacking PRs')
    if (refused) throw new Error(refused)
    return stack.addLayer(ws)
  })
  h('stack:switch', (id: string, branch: string) => stack.switchLayer(findWs(id), branch))
  h('stack:restack', async (id: string, ontoBase: boolean) => {
    const r = await stack.restack(findWs(id), ontoBase)
    if (r.conflict) throw new Error(`Restacking ${r.conflict.branch} stopped on conflicts in ${r.conflict.files.join(', ')}. Ask the agent to resolve them, then restack again.`)
  })
  h('stack:setAuto', (id: string, on: boolean) => stack.setAuto(findWs(id), on))
  h('stack:feedback', (id: string, chatId: string, opts: FeedbackOptions) => stack.addressFeedback(findWs(id), findChat(chatId), opts))
  h('stack:continue', (id: string) => stack.continueJob(findWs(id)))
  h('stack:stop', (id: string) => stack.stopJob(findWs(id)))
  h('stack:dissolve', (id: string) => stack.dissolve(findWs(id)))
  h('stack:linkGithub', (id: string) => stack.linkGithub(findWs(id)))
  h('stack:mergeThrough', (id: string, branch: string) => stack.mergeThrough(findWs(id), branch))
  h('stack:installCli', () => stack.installCli())
  h('checks:get', async (id: string) => {
    const ws = await wsForPr(id)
    return gh.checks(ws.path, prRef(ws))
  })
  h('checks:rerun', (id: string, link: string) => gh.rerunFailed(findWs(id).path, link))
  h('ws:artifacts', (id: string) => artifacts(findWs(id)))
  h('ws:readFile', (id: string, rel: string) => readPreview(findWs(id), rel))
  h('ws:writeFile', (id: string, rel: string, content: string, expected: string | null) => saveFile(findWs(id).path, rel, content, expected))
  h('chat:revert', (id: string, itemId: string) => {
    const chat = findChat(id)
    return agent.revert(chat, findWs(chat.workspaceId), itemId)
  })
  h('settings:save', (patch: Partial<Settings>) => {
    const s = store.get()
    s.settings = { ...s.settings, ...patch }
    s.settings.extras = normalizeExtras(s.settings.extras)
    s.settings.telemetry = normalizeTelemetry(s.settings.telemetry)
    s.settings.duet = normalizeDuet(s.settings.duet)
    store.save()
    if ('duet' in patch) void applyDuet()
    if ('theme' in patch || 'customTheme' in patch) applyNativeTheme(s.settings)
    if ('archiveRetentionDays' in patch || 'archiveDeleteBranches' in patch) void archive.cleanupArchives()
    updates.onSettingsChanged(Object.keys(patch))
    if ('reviews' in patch) reviewWatch.reschedule()
    if ('usageHistory' in patch) usageHistory.configureUsageHistory(usageHistorySettings(s.settings.usageHistory))
    if ('roleModels' in patch) {
      s.settings.roleModels = cleanRoleModels(patch.roleModels, MODEL_IDS, EFFORT_IDS)
      store.save()
    }
    return s.settings
  })
  h('folder:repos', (path: string) => (typeof path === 'string' && isAbsolute(path) && existsSync(path) ? orchestrator.gitReposIn(path).map((r) => (r === '.' ? path : join(path, r))) : []))
  h('folder:pick', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : (r.filePaths[0] ?? null)
  })
  h('repo:clone', (url: string, dir?: string) => cloneAndAdd(url, dir))
  h('gh:repos', () => gh.listMyRepos())
  // The PRs list, with review updates on the PRs you review (src/main/reviewWatch.ts).
  h('prs:inbox', () => reviewWatch.check())
  // Opening a PR you review, or the PRs page: look at GitHub unless it was just looked at.
  h('reviews:checkSoon', () => reviewWatch.checkSoon())
  h('reviews:seen', (keys: string[]) => reviewWatch.seen(keys))
  h('models:details', () => {
    void cliOutputStyles() // warm the style list so the first menu that shows it isn't empty
    return modelDetails()
  })
  h('usage:dashboard', async (range: { from: number; to: number }) => {
    await usageHistory.syncTranscripts().catch(() => 0)
    const st = store.get()
    return buildDashboard({ readings: usageHistory.readings(range.from, range.to), msgs: usageHistory.messages(range.from, range.to), from: range.from, to: range.to, attribute: usageHistory.attributor(st), ...usageHistory.historyStart() })
  })
  h('usage:window', (o: { key: string; start: number; end: number }) =>
    windowDetail({ ...o, readings: usageHistory.readings(o.start, o.end), msgs: usageHistory.messages(o.start, o.end), attribute: usageHistory.attributor(store.get()) })
  )
  h('usage:csv', async (range: { from: number; to: number }) => {
    const day = (t: number) => new Date(t).toISOString().slice(0, 10)
    const r = await dialog.showSaveDialog(win!, { defaultPath: `claude-usage-${day(range.from)}-to-${day(range.to)}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] })
    if (r.canceled || !r.filePath) return null
    writeFileSync(r.filePath, usageCsv(usageHistory.messages(range.from, range.to), usageHistory.attributor(store.get())))
    return r.filePath
  })
  h('limits:get', (force?: boolean) => subscriptionLimits(store.get().settings.anthropicApiKey ?? '', !!force))
  h('conductor:preview', () => previewConductor())
  h('conductor:import', (opts: { useWorkspacesRoot: boolean }) => importConductor(opts))
  h('repo:quickstart', async (name: string) => {
    const slug = name.trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '')
    if (!slug) throw new Error('Enter a project name')
    const dest = join(REPOS_ROOT, slug)
    if (existsSync(dest)) throw new Error(`${dest} already exists`)
    mkdirSync(REPOS_ROOT, { recursive: true })
    await git.initRepo(dest)
    return addRepo(dest)
  })
  h('pr:merge', async (id: string) => {
    const ws = await wsForPr(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    if (!pr) throw new Error('No pull request for this branch')
    await gh.mergePr(ws.path, pr.number)
  })
  h('pr:ready', async (id: string) => {
    const ws = await wsForPr(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    if (!pr) throw new Error('No pull request for this branch')
    await gh.markPrReady(ws.path, pr.number)
  })
  h('pr:description', async (id: string) => {
    const ws = await wsForPr(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    if (!pr) throw new Error('No pull request for this branch')
    return gh.prDescription(ws.path, pr.number)
  })
  h('pr:editDescription', async (id: string, title: string, body: string) => {
    if (!title.trim()) throw new Error('The PR needs a title')
    const ws = await wsForPr(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    if (!pr) throw new Error('No pull request for this branch')
    await gh.editPrDescription(ws.path, pr.number, title.trim(), body)
    send('pr:changed', ws.id)
  })
  h('pr:update', async (id: string) => {
    const ws = await wsForPr(id)
    const pr = await gh.prForBranch(ws.path, prRef(ws))
    if (!pr) throw new Error('No pull request for this branch')
    await gh.updatePrBranch(ws.path, pr.number)
    try {
      await git.pullBranch(ws.path, ws.branch)
    } catch (e) {
      throw new Error(`The branch is updated on GitHub, but the worktree could not take the new commits: ${(e as Error).message}`)
    }
  })
  h('chat:send', (id: string, text: string, images: string[] = []) => {
    // The person wrote, so the orchestrator may wake itself again.
    autoWakes.delete(id)
    return sendFromPerson(findChat(id), text, images)
  })
  h('reflect:run', (wsId: string, feedback = '') => {
    const ws = findWs(wsId)
    const repo = store.get().repos.find((r) => r.id === ws.repoId)
    if (!repo) throw new Error('The repository for this workspace was removed')
    const model = store.get().settings.defaultModel
    return reflection.reflect(ws, repo, agentEnv(ws), isClaudeModel(model) ? model : 'opus', typeof feedback === 'string' ? feedback : '')
  })
  h('reflect:cancel', (wsId: string) => reflection.cancel(wsId))
  h('reflect:apply', async (wsId: string, proposals: ReflectProposal[]) => {
    const source = findWs(wsId)
    const repo = store.get().repos.find((r) => r.id === source.repoId)
    if (!repo) throw new Error('The repository for this workspace was removed')
    if (!proposals.length) throw new Error('No changes to apply')
    const { workspace, chat } = await createWorkspace(repo.id)
    for (const p of proposals) {
      if (!isReflectTarget(p.file)) throw new Error(`Not an agent setup file: ${p.file}`)
      const abs = insideWorkspace(workspace, p.file)
      mkdirSync(join(abs, '..'), { recursive: true })
      writeFileSync(abs, p.after)
    }
    workspace.title = 'Improve agent setup'
    workspace.named = true
    store.save()
    sendToChat(chat, reflection.applyPrompt(source, proposals, repo.defaultBranch, workspace.branch))
    return { workspace, chat }
  })
  h('advisor:act', (chatId: string, itemId: string, action: 'send' | 'dismiss') => {
    const chat = findChat(chatId)
    if (action === 'send' && agent.isRunning(chat.id)) throw new Error('Wait for the agent to finish first')
    const { item, message } = agent.resolveAdvice(chat, itemId, action)
    emitChat(chatId, { item, chat })
    // A plan review is sent because the user clicked "Revise the plan", so it reads as their message.
    if (message) sendToChat(chat, message, [], { fromAdvisor: item.kind === 'advisor' && item.source !== 'planReview' })
  })
  h('plan:review', (chatId: string, planItemId: string) => {
    const chat = findChat(chatId)
    const ws = findWs(chat.workspaceId)
    const env = workspaceEnv(ws)
    const key = store.get().settings.anthropicApiKey.trim()
    if (key) env.ANTHROPIC_API_KEY = key
    return agent.reviewPlan(chat, ws, planItemId, env, emitChat)
  })
  h('plan:read', (chatId: string) => {
    const chat = findChat(chatId)
    return agent.readPlan(store.chatItems(chat.id), chat.planEditedAt)
  })
  h('plan:write', (chatId: string, text: string) => {
    const chat = findChat(chatId)
    if (chat.status === 'running') throw new Error('Claude is working on the plan. Edit it once it stops.')
    agent.writePlan(chat, text)
  })
  h('chat:checkIn', (chatId: string, question?: string) => {
    const chat = findChat(chatId)
    const ws = findWs(chat.workspaceId)
    return checkIn.checkIn(chat, ws, question, agentEnv(ws, chat), emitChat)
  })
  h('chat:forwardCheckIn', (chatId: string, itemId: string) => {
    const chat = findChat(chatId)
    const question = checkIn.markForwarded(chatId, itemId)
    emitChat(chatId, { item: store.chatItems(chatId).find((x) => x.id === itemId) })
    if (!agent.isRunning(chat.id)) return sendToChat(chat, question)
    if (agent.pushMessage(chat, question, [], 'steer', emitChat)) return
    afterTurn.set(chat.id, [...(afterTurn.get(chat.id) ?? []), { text: question, images: [] }])
  })
  h('chat:stop', (id: string, opts?: { force?: boolean }) => agent.stop(id, { force: !!opts?.force }))
  h('chat:stopTask', (id: string, taskId: string) => agent.stopTask(id, taskId))
  h('chat:outputStyles', async (wsId?: string) => listOutputStyles(wsId ? findWs(wsId).path : homedir(), homedir(), await cliOutputStyles()))
  // MCP servers, managed through Claude Code itself in the repo's main checkout.
  const mcpRepo = (repoId: string) => {
    const repo = store.get().repos.find((r) => r.id === repoId)
    if (!repo) throw new Error('Repository not found')
    const key = store.get().settings.anthropicApiKey.trim()
    return { cwd: repo.path, env: key ? { ANTHROPIC_API_KEY: key } : ({} as Record<string, string>) }
  }
  h('mcp:status', (repoId: string) => {
    const r = mcpRepo(repoId)
    return mcp.status(r.cwd, r.env)
  })
  h('mcp:add', (repoId: string, spec) => {
    const r = mcpRepo(repoId)
    return mcp.add(r.cwd, r.env, spec)
  })
  h('mcp:remove', (repoId: string, name: string, scope: string) => {
    const r = mcpRepo(repoId)
    return mcp.remove(r.cwd, r.env, name, scope)
  })
  h('mcp:toggle', (repoId: string, name: string, enabled: boolean) => {
    const r = mcpRepo(repoId)
    return mcp.toggle(r.cwd, r.env, name, !!enabled)
  })
  h('mcp:reconnect', (repoId: string, name: string) => {
    const r = mcpRepo(repoId)
    return mcp.reconnect(r.cwd, r.env, name)
  })
  h('mcp:signIn', (repoId: string) => mcp.openSignIn(mcpRepo(repoId).cwd))
  // Plugins and skills, through `claude plugin …`.
  const pr = (repoId: string) => mcpRepo(repoId)
  h('plugins:installed', (repoId: string) => plugins.installed(pr(repoId).cwd, pr(repoId).env))
  h('plugins:available', (repoId: string, fresh?: boolean) => plugins.available(pr(repoId).cwd, pr(repoId).env, !!fresh))
  h('plugins:marketplaces', (repoId: string) => plugins.marketplaces(pr(repoId).cwd, pr(repoId).env))
  h('plugins:addMarketplace', (repoId: string, source: string) => plugins.addMarketplace(pr(repoId).cwd, pr(repoId).env, String(source)))
  h('plugins:removeMarketplace', (repoId: string, name: string) => plugins.removeMarketplace(pr(repoId).cwd, pr(repoId).env, String(name)))
  h('plugins:install', (repoId: string, id: string, scope: string, acceptSha?: string) => plugins.install(pr(repoId).cwd, pr(repoId).env, String(id), String(scope), acceptSha))
  h('plugins:uninstall', (repoId: string, id: string, scope: string) => plugins.uninstall(pr(repoId).cwd, pr(repoId).env, String(id), String(scope)))
  h('plugins:setEnabled', (repoId: string, id: string, enabled: boolean, scope: string) => plugins.setEnabled(pr(repoId).cwd, pr(repoId).env, String(id), !!enabled, String(scope)))
  h('plugins:details', (repoId: string, id: string) => plugins.details(pr(repoId).cwd, pr(repoId).env, String(id)))
  h('plugins:localSkills', (repoId: string) => plugins.localSkills(pr(repoId).cwd))
  // Windows: Git (with Git Bash) and the GitHub CLI that agents and scripts need, if missing.
  h('system:missingTools', () => missingWindowsTools())
  h('shell:reveal', (p: string) => {
    // Only Claude Code's own folder, a repo or a workspace, so a renderer can't point Finder anywhere.
    if (typeof p !== 'string' || !isAbsolute(p) || !existsSync(p)) return
    const st = store.get()
    const roots = [join(homedir(), '.claude'), ...st.repos.map((r) => r.path), ...st.workspaces.map((w) => w.path)]
    if (roots.some((root) => isInside(root, p))) shell.showItemInFolder(p)
  })
  h('chat:phone', (id: string) => {
    const chat = findChat(id)
    const ws = findWs(chat.workspaceId)
    return remote.continueOnPhone(chat, ws, agentEnv(ws, chat), emitChat, (i, c) => send('pty:exit', i, c), (i, d) => send('pty:data', i, d))
  })
  h('chat:cloud', (id: string, task: string) => {
    const chat = findChat(id)
    const ws = findWs(chat.workspaceId)
    return cloud.runInCloud(chat, ws, typeof task === 'string' ? task : '', agentEnv(ws, chat), emitChat, cloudOut)
  })
  h('chat:cloudSend', (id: string, text: string) => {
    const chat = findChat(id)
    const ws = findWs(chat.workspaceId)
    return cloud.sendToCloud(chat, ws, String(text ?? ''), agentEnv(ws, chat), emitChat)
  })
  h('chat:cloudBack', (id: string) => {
    const chat = findChat(id)
    const ws = findWs(chat.workspaceId)
    return cloud.teleportBack(chat, ws, agentEnv(ws, chat), emitChat, cloudOut)
  })
  h('chat:cloudForget', (id: string) => cloud.forgetCloud(findChat(id), emitChat))
  h('chat:desktop', (id: string) => {
    const chat = findChat(id)
    const ws = findWs(chat.workspaceId)
    return desktop.openInDesktop(chat, ws, agentEnv(ws, chat), emitChat)
  })
  h('chat:desktopBack', (id: string) => {
    const chat = findChat(id)
    return desktop.bringBackFromDesktop(chat, findWs(chat.workspaceId), emitChat)
  })
  h('chat:phoneBack', (id: string) => {
    const chat = findChat(id)
    return remote.bringBack(chat, findWs(chat.workspaceId), emitChat)
  })
  ipcMain.on('permission:respond', (_e, id: string, d: 'allow' | 'always' | 'deny', answers?: Record<string, string>) => agent.respondPermission(id, d, answers))
  h('permission:pending', () => agent.pendingPermissions())
  h('git:changes', (wsId: string) => {
    const ws = findWs(wsId)
    return git.changes(ws.path, diffBase(ws))
  })
  h('git:stats', async (wsId: string) => {
    const ws = findWs(wsId)
    try {
      return git.summarize(await git.changes(ws.path, diffBase(ws)))
    } catch {
      return { additions: 0, deletions: 0, files: 0 }
    }
  })
  h('git:fileDiff', (wsId: string, file: string, full?: boolean) => {
    const ws = findWs(wsId)
    return git.fileDiff(ws.path, diffBase(ws), file, !!full)
  })
  h('git:imageDiff', async (wsId: string, file: string): Promise<ImageDiff> => {
    const ws = findWs(wsId)
    insideWorkspace(ws, file)
    if (!isImageFile(file)) throw new Error('Not an image file')
    const v = await git.fileVersions(ws.path, diffBase(ws), file)
    return { before: imageSide(file, v.before), after: imageSide(file, v.after) }
  })
  h('pty:create', (id: string, wsId: string) => {
    const ws = findWs(wsId)
    return pty.create(id, ws.path, terminalEnv(ws), (i, d) => send('pty:data', i, d), (i, c) => send('pty:exit', i, c))
  })
  h('pty:attach', (id: string) => pty.attach(id))
  h('duet:status', () => duet.duetStatus())
  h('duet:restart', () => duet.restart())
  h('outsideApps:config', () => outsideAppsConfig())
  h('outsideApps:reset', async () => {
    await applyOutsideApps({ reset: true })
    return outsideAppsConfig()
  })
  ipcMain.on('pty:write', (_e, id: string, d: string) => {
    terminalRun.onInput(id, d)
    pty.write(id, d)
  })
  h('terminal:run', (opts: { terminalId: string; workspaceId: string; chatId: string; itemId: string; command: string }) => {
    const ws = findWs(opts.workspaceId)
    // Only the workspace's own terminal tabs, never a script or remote terminal.
    const prefix = `${ws.id}:term-`
    if (!opts.terminalId.startsWith(prefix) || !/^\d+$/.test(opts.terminalId.slice(prefix.length))) throw new Error('Not a terminal of this workspace')
    if (findChat(opts.chatId).workspaceId !== ws.id) throw new Error('That chat is in another workspace')
    return terminalRun.start(opts)
  })
  h('terminal:busy', (id: string) => terminalRun.isCapturing(id) || pty.hasForegroundProgram(id))
  h('terminal:detach', (runId: string) => terminalRun.detach(runId))
  h('terminal:runs', () => terminalRun.list())
  ipcMain.on('pty:resize', (_e, id: string, c: number, r: number) => pty.resize(id, c, r))
  ipcMain.on('pty:kill', (_e, id: string) => pty.kill(id))
  h('updates:status', () => updates.getStatus())
  h('updates:check', (which?: 'app' | 'claude' | 'all') => updates.checkNowFor(which))
  h('updates:install-app', (opts?: { now?: boolean }) => updates.installAppUpdate(opts))
  h('updates:cancel-restart', () => updates.cancelRestart())
  h('updates:notes', () => updates.releaseNotes())
  h('updates:update-claude', () => updates.updateClaude())
  h('whats-new:get', () => whatsNew.whatsNew())
  h('whats-new:seen', (ids: string[]) => whatsNew.seen(ids))
  h('artifacts:sign-in', (url?: string) => claudeArtifacts.openSignIn(typeof url === 'string' ? url : undefined))
  h('artifacts:sign-out', () => claudeArtifacts.signOut())
  h('shell:open', (url: string) => {
    if (/^https?:\/\//.test(url)) return shell.openExternal(url)
  })
  h('ws:link-context', async (id: string) => {
    const s = store.get()
    const ws = s.workspaces.find((w) => w.id === id)
    const repo = ws && s.repos.find((r) => r.id === ws.repoId)
    if (!ws || !repo) return {}
    return { slug: await repoSlug(repo), ref: ws.branch || repo.defaultBranch, root: ws.path }
  })
  h('link:preview', async (url: string, fresh?: boolean): Promise<LinkPreviewResult> => {
    const preview = await linkPreview(url, fresh)
    const slug = (preview.repo || '').toLowerCase()
    const s = store.get()
    let repoId: string | undefined
    for (const r of s.repos) {
      if (r.githubOwner === '') continue
      if ((await repoSlug(r))?.toLowerCase() === slug) {
        repoId = r.id
        break
      }
    }
    if (!repoId || preview.kind !== 'pr') return { preview, repoId }
    const branch = prBranch({ number: preview.number, headRefName: preview.head, isCrossRepository: preview.isCrossRepository })
    const workspaceId = workspaceForPr(s.workspaces, repoId, { number: preview.number, branch })?.id
    return { preview, repoId, workspaceId }
  })
  h('clipboard:write', (c: { html?: string; text: string }) =>
    clipboard.write([new ClipboardItem({ 'text/plain': c.text ?? '', ...(c.html ? { 'text/html': `<meta charset="utf-8">${c.html}` } : {}) })])
  )
  ipcMain.on('menu:context', (e, opts: { link?: string; selection?: boolean }) => {
    const items: Electron.MenuItemConstructorOptions[] = []
    const link = opts.link
    if (link) {
      if (/^(https?|mailto):/i.test(link)) items.push({ label: 'Open Link', click: () => void shell.openExternal(link) })
      items.push({ label: 'Copy Link', click: () => void clipboard.writeText(link.replace(/^mailto:/i, '')) })
    }
    if (opts.selection) {
      if (items.length) items.push({ type: 'separator' })
      items.push({ label: 'Copy', click: () => e.sender.copy() }, { label: 'Copy for Slack', click: () => e.sender.send('menu', 'copy-slack') })
    }
    if (!items.length) return
    Menu.buildFromTemplate(items).popup({ window: BrowserWindow.fromWebContents(e.sender) ?? undefined })
  })
}

function buildMenu() {
  const m = (action: string) => () => send('menu', action)
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      role: 'appMenu',
      submenu: [
        { role: 'about' },
        { label: 'Check for Updates…', click: () => void updates.checkNow(win) },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,', click: m('settings') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'File',
      submenu: [
        { label: 'Add Repository…', accelerator: 'CmdOrCtrl+O', click: m('add-repo') },
        { label: 'New Workspace', accelerator: 'CmdOrCtrl+N', click: m('new-workspace') },
        { label: 'New Chat Tab', accelerator: 'CmdOrCtrl+T', click: m('new-chat') },
        { label: 'Close Chat Tab', accelerator: 'CmdOrCtrl+W', click: m('close-chat') },
        { type: 'separator' },
        { label: 'Run', accelerator: 'CmdOrCtrl+R', click: m('run') },
        { label: 'Next Unread', accelerator: 'CmdOrCtrl+Shift+U', click: m('next-unread') },
        { label: 'Search…', accelerator: 'CmdOrCtrl+K', click: m('search') },
        { label: 'Go to File…', accelerator: 'CmdOrCtrl+P', click: m('file-picker') },
        { label: 'Search in Files…', accelerator: 'CmdOrCtrl+Shift+F', click: m('search-files') },
        { label: 'Open Shared Session…', click: m('open-share') },
        { type: 'separator' },
        { role: 'close', accelerator: 'CmdOrCtrl+Shift+W' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { label: 'Copy for Slack', accelerator: 'CmdOrCtrl+Alt+C', click: m('copy-slack') },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { label: 'Toggle Sidebar', accelerator: 'CmdOrCtrl+B', click: m('toggle-sidebar') },
        { label: 'Toggle Right Panel', accelerator: 'CmdOrCtrl+Alt+B', click: m('toggle-right') },
        { label: 'Expand Right Panel', accelerator: 'CmdOrCtrl+Shift+E', click: m('expand-right') },
        { label: 'Toggle Terminal', accelerator: 'CmdOrCtrl+J', click: m('toggle-terminal') },
        { type: 'separator' },
        { label: 'Back', accelerator: 'CmdOrCtrl+[', click: m('back') },
        { label: 'Forward', accelerator: 'CmdOrCtrl+]', click: m('forward') },
        { type: 'separator' },
        { label: 'Split Right', accelerator: 'CmdOrCtrl+\\', click: m('split-right') },
        { label: 'Split Down', accelerator: 'CmdOrCtrl+Shift+\\', click: m('split-down') },
        { label: 'Maximize Pane', accelerator: 'CmdOrCtrl+Shift+Return', click: m('maximize-pane') },
        { label: 'Close Pane', accelerator: 'CmdOrCtrl+Alt+W', click: m('close-pane') },
        { label: 'Focus Pane Left', accelerator: 'CmdOrCtrl+Alt+Left', click: m('focus-left') },
        { label: 'Focus Pane Right', accelerator: 'CmdOrCtrl+Alt+Right', click: m('focus-right') },
        { label: 'Focus Pane Above', accelerator: 'CmdOrCtrl+Alt+Up', click: m('focus-top') },
        { label: 'Focus Pane Below', accelerator: 'CmdOrCtrl+Alt+Down', click: m('focus-bottom') },
        { type: 'separator' },
        { role: 'reload', accelerator: 'CmdOrCtrl+Shift+R' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'togglefullscreen' }
      ]
    },
    { role: 'windowMenu' },
    { role: 'help', submenu: [
        { label: 'Comment on Choo Choo…', accelerator: 'CmdOrCtrl+Shift+K', click: m('comment-mode') },
        { label: 'Ask how Choo Choo works…', click: m('ask-mode') }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** Match native chrome (menus, window background) to the chosen theme. */
function applyNativeTheme(settings: Settings) {
  nativeTheme.themeSource = settings.theme === 'system' ? 'system' : resolveTheme(settings.theme, true, settings.customTheme).dark ? 'dark' : 'light'
  win?.setBackgroundColor(windowBackground(settings))
  updateTitleBarOverlay(settings)
}

/** Off macOS the window buttons are drawn by Electron over the title bar, in the theme's colors. */
function updateTitleBarOverlay(settings: Settings) {
  if (!win || win.isDestroyed() || process.platform === 'darwin') return
  try {
    win.setTitleBarOverlay(titleBarOverlay(resolveTheme(settings.theme, nativeTheme.shouldUseDarkColors, settings.customTheme)))
  } catch {
    // Window without an overlay.
  }
}

function windowBackground(settings: Settings) {
  return resolveTheme(settings.theme, nativeTheme.shouldUseDarkColors, settings.customTheme).tokens.bg
}

/**
 * Web links open in the default browser, never inside the app: new-window links (target=_blank)
 * and plain links that would navigate the window away from the app alike.
 */
app.on('web-contents-created', (_e, contents) => {
  // Artifact panes and the claude.ai sign-in window have their own rules (artifacts.ts).
  if (claudeArtifacts.isArtifactContents(contents)) return
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (e, url) => {
    const appUrl = process.env.ELECTRON_RENDERER_URL
    if (appUrl && url.startsWith(appUrl)) return // dev-server reloads
    if (url.startsWith('file://')) return
    e.preventDefault()
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
  })
})

function createWindow() {
  applyNativeTheme(store.get().settings)
  win = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: windowBackground(store.get().settings),
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 14 } }
      : {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: titleBarOverlay(resolveTheme(store.get().settings.theme, nativeTheme.shouldUseDarkColors, store.get().settings.customTheme))
        }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      // Only for Claude artifact panes; artifacts.ts checks every webview as it attaches.
      webviewTag: true
    }
  })
  win.once('ready-to-show', () => win?.show())
  // "System" follows the OS light/dark switch, so the window buttons follow it too. Off macOS the app
  // quits with its window, so this registers once.
  if (process.platform !== 'darwin') nativeTheme.on('updated', () => updateTitleBarOverlay(store.get().settings))
  // window-all-closed never fires while add-ons' unseen background window is open, so quit from here.
  win.on('closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  // Text fields get a native menu with spelling suggestions and Learn Spelling; chat text and links
  // have their own menu (menu:context), which prevents this event from firing.
  win.webContents.on('context-menu', (_e, params) => {
    const wc = win?.webContents
    if (!wc) return
    const items = editMenuItems(params, {
      replace: (w) => wc.replaceMisspelling(w),
      learn: (w) => wc.session.addWordToSpellCheckerDictionary(w)
    })
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win ?? undefined })
  })
  win.webContents.on('did-finish-load', () => {
    if (pendingLink) send('share:link', pendingLink)
    pendingLink = null
  })
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

// GUI apps on macOS, and Linux apps started from a desktop launcher, can start with a minimal PATH.
// Pick up the login shell's PATH so git, gh and claude resolve. On Linux only packaged builds do
// this, so dev runs and the demo recorder (which puts a stand-in gh on PATH) keep the PATH they got.
async function fixPath() {
  if (process.platform !== 'darwin' && !(process.platform === 'linux' && app.isPackaged)) return
  const { execFile } = await import('node:child_process')
  await new Promise<void>((resolve) => {
    execFile(process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash'), ['-ilc', 'printf "%s" "$PATH"'], { timeout: 5000 }, (err, out) => {
      if (!err && out) process.env.PATH = out.trim().split('\n').pop()
      resolve()
    })
  })
}

// choo-choo://share links open the shared session. macOS can deliver one before the window exists.
let pendingLink: string | null = null
function openLink(url: string) {
  if (!url.startsWith('choo-choo://')) return
  if (win && !win.isDestroyed() && !win.webContents.isLoading()) {
    send('share:link', url)
    win.show()
    win.focus()
  } else pendingLink = url
}
app.on('open-url', (e, url) => {
  e.preventDefault()
  openLink(url)
})
// Linux and Windows deliver links on the command line: the first launch gets it in argv, and a second
// launch hands its argv to the running app and quits. Packaged builds only, so dev runs are unchanged.
if ((process.platform === 'linux' || process.platform === 'win32') && app.isPackaged) {
  const linkIn = (argv: string[]) => argv.find((a) => a.startsWith('choo-choo://'))
  if (!app.requestSingleInstanceLock()) app.exit(0)
  app.on('second-instance', (_e, argv) => {
    const url = linkIn(argv)
    if (url) openLink(url)
    else if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
  })
  const first = linkIn(process.argv)
  if (first) pendingLink = first
}
if (process.defaultApp) {
  if (process.argv[1]) app.setAsDefaultProtocolClient('choo-choo', process.execPath, [resolve(process.argv[1])])
} else app.setAsDefaultProtocolClient('choo-choo')

addonHost.registerScheme()

// Name the app explicitly so the menu bar and About panel say Choo Choo, not Electron, in dev too.
app.setName('Choo Choo')
// Windows shows notifications only for an app with a user model id (the appId in electron-builder.yml).
if (process.platform === 'win32') app.setAppUserModelId('dev.benbentwo.choochoo')
app.setAboutPanelOptions({ applicationName: 'Choo Choo', applicationVersion: app.getVersion() })

app.whenReady().then(async () => {
  await fixPath()
  // Packaged builds get the icon from the .icns; in dev, show the brand icon in the Dock too.
  if (!app.isPackaged && process.platform === 'darwin') app.dock?.setIcon(join(app.getAppPath(), 'resources/icon.png'))
  store.load()
  // Before anything saves state, so a fresh install is still told apart from an update.
  whatsNew.whatsNew()
  initLimitsHistory(join(app.getPath('userData'), 'data'))
  usageHistory.initUsageHistory(join(app.getPath('userData'), 'data'), usageHistorySettings(store.get().settings.usageHistory))
  // Copy new transcript lines now and then, so history outlives Claude Code's 30-day cleanup.
  setTimeout(() => void usageHistory.syncTranscripts().catch(() => 0), 15_000)
  setInterval(() => void usageHistory.syncTranscripts().catch(() => 0), 15 * 60_000)
  // Projects added before avatars existed: look up their GitHub owner once.
  void Promise.all(store.get().repos.filter((r) => r.githubOwner === undefined).map(async (r) => (r.githubOwner = existsSync(r.path) ? await git.githubOwner(r.path) : ''))).then(() => {
    store.save()
    send('state:changed')
  })
  claudeArtifacts.setupArtifacts({ send, window: () => win })
  registerIpc()
  addonHost.start(addonDeps)
  cloud.recoverAfterRestart()
  void remote.recoverAfterRestart((id) => store.get().workspaces.find((w) => w.id === id), emitChat)
  archive.startArchiveCleanup(() => send('state:changed'))
  registerShareIpc({
    workspacesRoot: WORKSPACES_ROOT,
    reposRoot: REPOS_ROOT,
    findWs,
    addRepo,
    newChat,
    runSetup: (ws) => void runScript(ws, 'setup'),
    notifyChanged: () => send('state:changed')
  })
  registerUiComment({
    getWin: () => win,
    repos: () => store.get().repos,
    reposRoot: REPOS_ROOT,
    addRepo,
    createWorkspace: (repoId, o) => createWorkspace(repoId, undefined, [], o),
    projectExists: (id) => !!store.get().groups?.some((g) => g.id === id),
    setProject: (wsId, groupId) => void projectEdits.setWorkspaceProject(projectDeps, findWs(wsId), groupId),
    sendToChat: (chat, text, images) => sendToChat(chat, text, images)
  })
  registerUiAsk()
  localMcp.configure({ dir: join(app.getPath('userData'), 'local-mcp'), version: app.getVersion(), runtime: process.execPath })
  void applyDuet()
  buildMenu()
  createWindow()
  automations.init({
    chatFor: automationChat,
    send: (chat, text) => sendToChat(chat, text),
    isRunning: (id) => agent.isRunning(id),
    loadPrs: async () => (await loadPrInbox()).prs,
    loadRepoItems: async (repoId) => {
      const repo = store.get().repos.find((r) => r.id === repoId)
      if (!repo || !existsSync(repo.path)) throw new Error('Repo not found')
      const slug = githubSlug(await originUrl(repo.path).catch(() => ''))
      if (!slug) throw new Error('Not a GitHub repo')
      return { slug, items: await gh.recentIssues(repo.path) }
    },
    changed: () => {
      store.save()
      send('state:changed')
    },
    loadWatched: (pattern) => gh.watchedItems(pattern),
    prDetails: async (repo, number) => gh.prDetails(repo, number, await viewerLogin()),
    viewer: viewerLogin,
    usage: async () => {
      const claude = (await subscriptionLimits(store.get().settings.anthropicApiKey ?? '')).find((l) => l.provider === 'claude')
      if (!claude) return null
      const pct = (key: string) => claude.windows.find((w) => w.key === `claude:${key}`)?.percent
      return { fiveHour: pct('five_hour'), week: pct('seven_day') }
    },
    runningCount: () => agent.runningCount(),
    addToProject: async (groupId, repo, clone) => (await addRepoToProject(groupId, repo, { clone })).id,
    repoIdFor: async (slug) => {
      for (const r of store.get().repos) if ((await repoSlug(r))?.toLowerCase() === slug.toLowerCase()) return r.id
      return undefined
    },
    openWorkspace: (a, repoId, item, action) => automationWorkspace(a, repoId, item, action),
    startThread: async (a, text) => {
      if (a.target.kind !== 'project') throw new Error('Threads need a project')
      const { workspace } = await openGroupOrchestrator(a.target.groupId)
      const chat = newThread(workspace, a.name)
      sendToChat(chat, `[Automation "${a.name}" from Choo Choo, not from the person.]\n\n${text}`)
      return chat
    },
    notify: (title, body) => {
      if (!store.get().settings.notifications || !Notification.isSupported()) return
      const n = new Notification({ title, body })
      n.on('click', () => {
        win?.show()
        win?.focus()
      })
      n.show()
    }
  })
  let awake: number | null = null
  continueWork.init({
    send: (chat, text, images) => sendToChat(chat, text, images),
    isRunning: (id) => agent.isRunning(id),
    limits: async (force) => (await subscriptionLimits(store.get().settings.anthropicApiKey ?? '', force)).find((l) => l.provider === 'claude') ?? null,
    projectOf: (chatId) => {
      const chat = store.get().chats.find((c) => c.id === chatId)
      const ws = chat && store.get().workspaces.find((w) => w.id === chat.workspaceId)
      if (!ws) return undefined
      // Orchestrators carry their project in groupId; the work a project started carries it in orchestratorId.
      const own = ws.groupId ?? (ws.orchestratorId && store.get().groups?.some((g) => g.id === ws.orchestratorId) ? ws.orchestratorId : undefined)
      return own ?? (store.get().settings.experimentalProjects ? store.get().groups?.find((g) => g.repoIds.includes(ws.repoId))?.id : undefined) ?? ws.repoId
    },
    notify: (title, body) => {
      if (!store.get().settings.notifications || !Notification.isSupported()) return
      const n = new Notification({ title, body })
      n.on('click', () => {
        win?.show()
        win?.focus()
      })
      n.show()
    },
    keepAwake: (on) => {
      if (on && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension')
      else if (!on && awake !== null) {
        powerSaveBlocker.stop(awake)
        awake = null
      }
    },
    onReset: () => automations.onUsageReset(),
    changed: () => {
      store.save()
      send('state:changed')
    }
  })
  powerMonitor.on('resume', () => continueWork.onWake())
  updates.startUpdater(send, { busy: () => agent.runningCount() })
  // Chats a restart cut off: give the app a moment to settle, then pick them up.
  setTimeout(resumeInterrupted, 3_000)
  // Threads whose work finished while the app was closed.
  setTimeout(() => {
    for (const c of store.get().chats) if (c.thread && !c.resolved) void checkThreadResolve(c.id)
  }, 20_000)
  reviewWatch.start({
    loadInbox: loadPrInbox,
    broadcast: (inbox) => send('prs:inbox', inbox),
    onUpdates: (updates) => void automations.onReviewUpdates(updates),
    notify: (pr, title, body) => {
      if (!Notification.isSupported()) return
      const n = new Notification({ title, body })
      n.on('click', () => {
        win?.show()
        win?.focus()
        send('reviews:open', pr)
      })
      n.show()
    }
  })
  // PR and check changes: cheap ETag probes, and the UI refetches only when one reports a change.
  const prWatch = startPrWatch({
    // Agents switch branches on their own (gh pr checkout); follow them before probing GitHub.
    beforeTick: async () => {
      for (const w of store.get().workspaces) await catchUpBranch(w)
    },
    targets: () => {
      const s = store.get()
      return s.workspaces
        .filter((w) => !w.archived && !w.orchestrator)
        .flatMap((w) => {
          const repo = s.repos.find((r) => r.id === w.repoId)
          return repo?.githubOwner && w.branch !== repo.defaultBranch ? [{ id: w.id, path: w.path, branch: w.branch, pr: w.stack ? undefined : w.prNumber }] : []
        })
    },
    focused: () => !!win?.isFocused(),
    onChange: (wsId) => {
      send('pr:changed', wsId)
      void checkThreadResolve(store.get().workspaces.find((w) => w.id === wsId)?.threadId)
    }
  })
  app.on('browser-window-focus', () => prWatch.poke())
  app.on('activate', () => {
    // The unseen window that hosts add-ons' background pages doesn't count as the app being open.
    if (!win || win.isDestroyed()) createWindow()
  })
})

app.on('before-quit', () => {
  // Turns cut off here pick up on the next launch (resumeInterrupted).
  if (agent.runningCount()) agent.markInterrupted(updates.isRestartingForUpdate() ? 'update' : 'quit')
  agent.stopAll()
  duet.stop()
  localMcp.stop()
  store.flush()
  terminalRun.abandon()
  pty.killAll()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
