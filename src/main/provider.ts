import { cliModelId, providerOfModel } from '@shared/models'
import { runCodex } from './codex'
import { runGemini } from './gemini'
import type { ProviderResult, ProviderRun } from './cliProvider'

export { cliSpawnPlan, providerAuthHint, writeTempImages, type ProviderResult, type ProviderRun } from './cliProvider'

/** Runs one turn on a non-Claude CLI provider (Google Gemini CLI or OpenAI Codex CLI). */
export function runCliProvider(o: ProviderRun): Promise<ProviderResult> {
  const provider = providerOfModel(o.model)
  const cliModel = cliModelId(o.model)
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
      sessionId: o.sessionId,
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
