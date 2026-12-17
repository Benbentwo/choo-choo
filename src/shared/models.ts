/**
 * Model providers and model catalog shared by main and renderer.
 * Every provider uses its official unmodified CLI with the person's own sign-in, or an optional API key
 * from Settings: Claude via the Agent SDK (`claude`), Google via `gemini`, and OpenAI via `codex`.
 */

export type ModelProvider = 'claude' | 'google' | 'openai'

export const MODEL_IDS = ['opus', 'fable', 'sonnet', 'haiku', 'gemini', 'neon', 'codex', 'astra'] as const
export type ModelId = (typeof MODEL_IDS)[number]

export interface ProviderInfo {
  id: ModelProvider
  label: string
  /** CLI binary name on PATH. */
  cli: string
  /** Optional API key env var supported by this CLI. */
  apiKeyEnv: string
  /** Install command shown when the CLI isn't found. */
  installHint: string
  /** Sign-in command shown when auth fails. */
  loginHint: string
}

export interface ModelInfo {
  id: ModelId
  label: string
  provider: ModelProvider
  /** Model flag value passed to the CLI (`-m <cliModel>`). Omitted to use the CLI's default model. */
  cliModel?: string
  /** Short fallback description when the provider doesn't report model metadata dynamically. */
  description?: string
}

export const PROVIDERS: Record<ModelProvider, ProviderInfo> = {
  claude: {
    id: 'claude',
    label: 'Claude',
    cli: 'claude',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    installHint: 'npm i -g @anthropic-ai/claude-code',
    loginHint: 'run `claude` and type /login'
  },
  google: {
    id: 'google',
    label: 'Google',
    cli: 'gemini',
    apiKeyEnv: 'GEMINI_API_KEY',
    installHint: 'npm i -g @google/gemini-cli',
    loginHint: 'run `gemini` to sign in'
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    cli: 'codex',
    apiKeyEnv: 'OPENAI_API_KEY',
    installHint: 'npm i -g @openai/codex',
    loginHint: 'run `codex login`'
  }
}

export const PROVIDER_ORDER: readonly ModelProvider[] = ['claude', 'google', 'openai']

export const MODEL_LIST: readonly ModelInfo[] = [
  { id: 'opus', label: 'Opus', provider: 'claude' },
  { id: 'fable', label: 'Fable', provider: 'claude' },
  { id: 'sonnet', label: 'Sonnet', provider: 'claude' },
  { id: 'haiku', label: 'Haiku', provider: 'claude' },
  { id: 'gemini', label: 'Gemini', provider: 'google', description: 'Gemini CLI default model' },
  { id: 'neon', label: 'Neon', provider: 'google', cliModel: 'gemini-4-neon', description: 'Gemini 4 Neon via Gemini CLI' },
  { id: 'codex', label: 'Codex', provider: 'openai', description: 'Codex CLI default model' },
  { id: 'astra', label: 'Astra', provider: 'openai', cliModel: 'gpt-6.3-astra', description: 'GPT-6.3 Astra via Codex CLI' }
]

const BY_ID: Record<ModelId, ModelInfo> = Object.fromEntries(MODEL_LIST.map((m) => [m.id, m])) as Record<ModelId, ModelInfo>

export interface ModelGroup {
  provider: ModelProvider
  label: string
  models: ModelInfo[]
}

/** Models grouped by provider in display order, for the composer menu and settings selects. */
export const MODEL_GROUPS: readonly ModelGroup[] = PROVIDER_ORDER.map((provider) => ({
  provider,
  label: PROVIDERS[provider].label,
  models: MODEL_LIST.filter((m) => m.provider === provider)
}))

export function modelInfo(id: ModelId): ModelInfo {
  return BY_ID[id] ?? BY_ID.opus
}

export function providerOfModel(id: ModelId): ModelProvider {
  return modelInfo(id).provider
}

export function isClaudeModel(id: ModelId): boolean {
  return providerOfModel(id) === 'claude'
}

export function modelName(id: ModelId): string {
  return BY_ID[id]?.label ?? id
}

/** CLI `-m` model identifier for non-Claude providers, or undefined to use the CLI's default. */
export function cliModelId(id: ModelId): string | undefined {
  return BY_ID[id]?.cliModel
}

/** True when the given string is a known ModelId. */
export function isModelId(value: string): value is ModelId {
  return value in BY_ID
}
