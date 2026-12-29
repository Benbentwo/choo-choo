/**
 * Model and thinking level by role in a project: its orchestrator chat ("router"), its threads, and the
 * workspaces they start. Settings › General holds the defaults; each project can override them
 * (RepoGroup.models); each chat's own model menu changes that chat. See docs/prd/usage-savings.md.
 */
import { orchestratorModel } from './geminiOrchestrator'
import type { Chat, Effort, ModelId, RepoGroup, Settings } from './types'

export type ModelRole = 'router' | 'thread' | 'workspace'

/** Unset fields fall through to the next level: project, then Settings for the role, then the default model. */
export interface ModelPick {
  model?: ModelId
  effort?: Effort
}

export type RoleModels = Partial<Record<ModelRole, ModelPick>>

export const MODEL_ROLES: { role: ModelRole; label: string; hint: string }[] = [
  { role: 'router', label: 'Project chat', hint: 'Sends each message to the right thread. Light work, so Sonnet at low effort is plenty.' },
  { role: 'thread', label: 'Threads', hint: 'Plans the work, writes tasks for workspaces and follows them to merge.' },
  { role: 'workspace', label: 'Workspaces threads start', hint: 'Does the coding. A thread can still pick another model for one task.' }
]

/**
 * Out of the box the project chat routes on Sonnet at low effort, threads plan and follow work on
 * Sonnet at medium, and the workspaces they start code on Opus at medium (Opus 5.5's own default).
 * Threads and workspaces were on the default model (Opus, high) until 2026-12; see docs/prd/usage-savings.md.
 */
export const DEFAULT_ROLE_MODELS: RoleModels = {
  router: { model: 'sonnet', effort: 'low' },
  thread: { model: 'sonnet', effort: 'medium' },
  workspace: { model: 'opus', effort: 'medium' }
}

/** Bump when DEFAULT_ROLE_MODELS gains a role, so saved settings pick up the new default once. */
export const ROLE_MODELS_VERSION = 2

/**
 * Saved role picks replace the defaults wholesale, so someone who changed only the project chat
 * would never get the thread and workspace defaults. Once per version bump, fills roles the person
 * left empty with the defaults; a role they set keeps their pick.
 */
export function upgradeRoleModels(s: Pick<Settings, 'roleModels' | 'roleModelsVersion'>): Pick<Settings, 'roleModels' | 'roleModelsVersion'> {
  // Nothing saved: DEFAULT_ROLE_MODELS already applies as a whole.
  if (!s.roleModels) return { roleModels: s.roleModels, roleModelsVersion: s.roleModelsVersion }
  if ((s.roleModelsVersion ?? 1) >= ROLE_MODELS_VERSION) return { roleModels: s.roleModels, roleModelsVersion: s.roleModelsVersion }
  const next: RoleModels = { ...s.roleModels }
  for (const role of ['thread', 'workspace'] as const) next[role] ??= { ...DEFAULT_ROLE_MODELS[role] }
  return { roleModels: next, roleModelsVersion: ROLE_MODELS_VERSION }
}

/**
 * A thread made before these defaults started on the default model. It gets the thread role's
 * model once, unless the person had already moved it off the default.
 */
export function adoptThreadPick(chat: Pick<Chat, 'model' | 'effort' | 'rolePicked'>, s: Pick<Settings, 'defaultModel' | 'defaultEffort' | 'roleModels' | 'experimentalGeminiOrchestrator'>, group?: Pick<RepoGroup, 'models'>): { model: ModelId; effort: Effort } | null {
  if (chat.rolePicked) return null
  if (chat.model !== s.defaultModel || chat.effort !== s.defaultEffort) return null
  return pickFor('thread', s, group)
}

export function roleModels(s: Pick<Settings, 'roleModels'>): RoleModels {
  return s.roleModels ?? DEFAULT_ROLE_MODELS
}

/**
 * The model and effort a new chat in this role starts on. Project chats and threads run on Claude,
 * or on Gemini with the experimental switch (shared/geminiOrchestrator.ts).
 */
export function pickFor(
  role: ModelRole,
  s: Pick<Settings, 'defaultModel' | 'defaultEffort' | 'roleModels' | 'experimentalGeminiOrchestrator'>,
  group?: Pick<RepoGroup, 'models'>
): { model: ModelId; effort: Effort } {
  const own = group?.models?.[role]
  const app = roleModels(s)[role]
  let model = own?.model ?? app?.model ?? s.defaultModel
  if (role !== 'workspace') model = orchestratorModel(model, s)
  return { model, effort: own?.effort ?? app?.effort ?? s.defaultEffort }
}

/** Keeps only known roles and values, dropping empty picks, for saving. */
export function cleanRoleModels(input: unknown, models: readonly string[], efforts: readonly string[]): RoleModels {
  const out: RoleModels = {}
  if (!input || typeof input !== 'object') return out
  for (const { role } of MODEL_ROLES) {
    const p = (input as Record<string, ModelPick | undefined>)[role]
    if (!p || typeof p !== 'object') continue
    const pick: ModelPick = {}
    if (typeof p.model === 'string' && models.includes(p.model)) pick.model = p.model
    if (typeof p.effort === 'string' && efforts.includes(p.effort)) pick.effort = p.effort
    if (pick.model || pick.effort) out[role] = pick
  }
  return out
}
