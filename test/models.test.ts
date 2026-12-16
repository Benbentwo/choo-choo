import { describe, it, expect } from 'vitest'
import { MODEL_GROUPS, MODEL_IDS, MODEL_LIST, PROVIDERS, cliModelId, isClaudeModel, isModelId, modelName, providerOfModel } from '../src/shared/models'
import { cliSpawnPlan, providerAuthHint } from '../src/main/cliProvider'

describe('model and provider catalog', () => {
  it('groups all models by provider (Claude, Google, OpenAI)', () => {
    expect(MODEL_GROUPS.map((g) => g.provider)).toEqual(['claude', 'google', 'openai'])
    expect(MODEL_GROUPS.map((g) => g.label)).toEqual(['Claude', 'Google', 'OpenAI'])
    expect(MODEL_GROUPS[0].models.map((m) => m.id)).toEqual(['opus', 'fable', 'sonnet', 'haiku'])
    expect(MODEL_GROUPS[1].models.map((m) => m.id)).toEqual(['gemini', 'neon'])
    expect(MODEL_GROUPS[2].models.map((m) => m.id)).toEqual(['codex', 'astra'])
    expect(MODEL_LIST.map((m) => m.id)).toEqual([...MODEL_IDS])
  })

  it('maps models to their providers, display names and CLI model flags', () => {
    expect(providerOfModel('opus')).toBe('claude')
    expect(providerOfModel('gemini')).toBe('google')
    expect(providerOfModel('neon')).toBe('google')
    expect(providerOfModel('codex')).toBe('openai')
    expect(providerOfModel('astra')).toBe('openai')

    expect(isClaudeModel('opus')).toBe(true)
    expect(isClaudeModel('fable')).toBe(true)
    expect(isClaudeModel('gemini')).toBe(false)
    expect(isClaudeModel('neon')).toBe(false)
    expect(isClaudeModel('codex')).toBe(false)
    expect(isClaudeModel('astra')).toBe(false)

    expect(cliModelId('gemini')).toBeUndefined()
    expect(cliModelId('neon')).toBe('gemini-4-neon')
    expect(cliModelId('codex')).toBeUndefined()
    expect(cliModelId('astra')).toBe('gpt-6.3-astra')

    expect(modelName('neon')).toBe('Neon')
    expect(modelName('astra')).toBe('Astra')
    expect(isModelId('neon')).toBe(true)
    expect(isModelId('astra')).toBe(true)
    expect(isModelId('unknown')).toBe(false)
    expect(PROVIDERS.google.apiKeyEnv).toBe('GEMINI_API_KEY')
    expect(PROVIDERS.openai.apiKeyEnv).toBe('OPENAI_API_KEY')
  })
})

describe('providerAuthHint', () => {
  it('returns provider-specific sign-in guidance on auth errors', () => {
    expect(providerAuthHint('claude', 'Not logged in')).toContain('/login')
    expect(providerAuthHint('google', 'API_KEY_INVALID: 401')).toContain('Gemini CLI')
    expect(providerAuthHint('google', 'Unauthenticated')).toContain('Gemini API key')
    expect(providerAuthHint('openai', '401 Unauthorized')).toContain('codex login')
    expect(providerAuthHint('openai', 'Invalid API key')).toContain('OpenAI API key')
    expect(providerAuthHint('google', 'Syntax error in file')).toBeNull()
    expect(providerAuthHint('openai', undefined)).toBeNull()
  })
})

describe('cliSpawnPlan', () => {
  it('resolves CLI binaries on PATH or standard install locations on POSIX', () => {
    const exists = (p: string) => p === '/opt/homebrew/bin/gemini'
    expect(cliSpawnPlan('gemini', ['--output-format', 'stream-json'], { platform: 'darwin', env: { PATH: '/usr/bin' }, home: '/Users/me', exists })).toEqual({
      file: '/opt/homebrew/bin/gemini',
      args: ['--output-format', 'stream-json'],
      shell: false
    })
  })

  it('falls back to bare command name when not found on POSIX', () => {
    expect(cliSpawnPlan('gemini', ['-p', 'hi'], { platform: 'linux', env: { PATH: '/usr/bin' }, home: '/home/me', exists: () => false })).toEqual({
      file: 'gemini',
      args: ['-p', 'hi'],
      shell: false
    })
  })

  it('resolves and escapes npm .cmd shims on Windows', () => {
    const exists = (p: string) => p === 'C:\\npm\\gemini.cmd'
    const plan = cliSpawnPlan('gemini', ['--output-format', 'stream-json'], { platform: 'win32', env: { PATH: 'C:\\npm' }, exists })
    expect(plan.shell).toBe(true)
    expect(plan.file).toBe('C:\\npm\\gemini.cmd')
  })
})
