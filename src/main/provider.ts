import { cliModelId, providerOfModel } from '@shared/models'
import { runCodex } from './codex'
import { runGemini } from './gemini'
import { AGY_SESSION, agyInstalled, agyModel, runAgy } from './antigravity'
import type { ProviderResult, ProviderRun } from './cliProvider'

export { cliSpawnPlan, providerAuthHint, writeTempImages, type ProviderResult, type ProviderRun } from './cliProvider'

/** Runs one turn on a non-Claude CLI provider (Google Gemini CLI or OpenAI Codex CLI). */
export function runCliProvider(o: ProviderRun): Promise<ProviderResult> {
  const provider = providerOfModel(o.model)
  const cliModel = cliModelId(o.model)
  if (provider === 'google' && googleCli(o.env) === 'agy') {
    // Sessions are kept as `agy:<conversation id>`; a Gemini CLI session can't be resumed here.
    const conversationId = o.sessionId?.startsWith(AGY_SESSION) ? o.sessionId.slice(AGY_SESSION.length) : undefined
    return runAgy({
      cwd: o.cwd,
      prompt: o.prompt,
      model: agyModel(cliModel, o.effort),
      effort: o.effort,
      readOnly: o.readOnly,
      permission: o.permission,
      additionalDirectories: o.additionalDirectories,
      settings: o.agySettings,
      conversationId,
      images: o.images,
      env: o.env,
      signal: o.signal,
      onSession: (id) => o.onSession(`${AGY_SESSION}${id}`),
      onModel: o.onModel,
      onSpawn: o.onSpawn,
      put: o.put
    })
  }
  if (provider === 'google') {
    return runGemini({
      cwd: o.cwd,
      prompt: o.prompt,
      model: cliModel,
      effort: o.effort,
      readOnly: o.readOnly,
      permission: o.permission,
      additionalDirectories: o.additionalDirectories,
      policyFiles: o.policyFiles,
      sessionId: o.sessionId?.startsWith(AGY_SESSION) ? undefined : o.sessionId,
      images: o.images,
      env: o.env,
      signal: o.signal,
      onSession: o.onSession,
      onModel: o.onModel,
      onSpawn: o.onSpawn,
      put: o.put
    })
  }
  if (provider === 'openai') {
    return runCodex({
      cwd: o.cwd,
      prompt: o.prompt,
      model: cliModel,
      effort: o.effort,
      readOnly: o.readOnly,
      additionalDirectories: o.additionalDirectories,
      threadId: o.sessionId,
      images: o.images,
      env: o.env,
      signal: o.signal,
      onThread: o.onSession,
      onModel: o.onModel,
      onSpawn: o.onSpawn,
      put: o.put
    })
  }
  return Promise.reject(new Error(`Unsupported CLI provider: ${provider}`))
}

/**
 * Which CLI runs Google models: Antigravity CLI (`agy`) for a personal Google account when it is
 * installed, Gemini CLI with a Gemini API key (Settings) or when `agy` isn't there.
 */
export function googleCli(env: Record<string, string | undefined>, installed = agyInstalled): 'agy' | 'gemini' {
  if (env.GEMINI_API_KEY) return 'gemini'
  return installed({ ...process.env, ...env }) ? 'agy' : 'gemini'
}
