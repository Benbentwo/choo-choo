import { describe, it, expect } from 'vitest'
import { DEFAULT_ROLE_MODELS, ROLE_MODELS_VERSION, adoptThreadPick, cleanRoleModels, pickFor, upgradeRoleModels } from '../src/shared/roleModels'

const settings = { defaultModel: 'opus' as const, defaultEffort: 'high' as const }

describe('models by role', () => {
  it('routes on Sonnet low, threads on Sonnet medium and workspaces on Opus medium out of the box', () => {
    expect(pickFor('router', settings)).toEqual({ model: 'sonnet', effort: 'low' })
    expect(pickFor('thread', settings)).toEqual({ model: 'sonnet', effort: 'medium' })
    expect(pickFor('workspace', settings)).toEqual({ model: 'opus', effort: 'medium' })
    expect(DEFAULT_ROLE_MODELS.router).toEqual({ model: 'sonnet', effort: 'low' })
  })
  it('fills roles left empty in saved settings with the new defaults once, keeping the person\'s picks', () => {
    const saved = { roleModels: { router: { model: 'haiku' as const }, workspace: { model: 'fable' as const } } }
    const up = upgradeRoleModels(saved)
    expect(up.roleModelsVersion).toBe(ROLE_MODELS_VERSION)
    expect(up.roleModels).toEqual({ router: { model: 'haiku' }, thread: { model: 'sonnet', effort: 'medium' }, workspace: { model: 'fable' } })
    // Done once: an empty role the person clears later stays empty.
    const cleared = { roleModels: { router: { model: 'haiku' as const } }, roleModelsVersion: ROLE_MODELS_VERSION }
    expect(upgradeRoleModels(cleared).roleModels).toEqual({ router: { model: 'haiku' } })
    // Nothing saved: the defaults already apply.
    expect(upgradeRoleModels({}).roleModels).toBeUndefined()
  })
  it('moves a thread still on the default model to the thread pick once', () => {
    expect(adoptThreadPick({ model: 'opus', effort: 'high' }, settings)).toEqual({ model: 'sonnet', effort: 'medium' })
    expect(adoptThreadPick({ model: 'fable', effort: 'high' }, settings)).toBeNull()
    expect(adoptThreadPick({ model: 'opus', effort: 'low' }, settings)).toBeNull()
    expect(adoptThreadPick({ model: 'opus', effort: 'high', rolePicked: true }, settings)).toBeNull()
  })
  it('lets Settings, then a project, override field by field', () => {
    const s = { ...settings, roleModels: { thread: { effort: 'medium' as const }, workspace: { model: 'fable' as const } } }
    expect(pickFor('router', s)).toEqual({ model: 'opus', effort: 'high' })
    expect(pickFor('thread', s)).toEqual({ model: 'opus', effort: 'medium' })
    const group = { models: { thread: { model: 'sonnet' as const }, workspace: { effort: 'max' as const } } }
    expect(pickFor('thread', s, group)).toEqual({ model: 'sonnet', effort: 'medium' })
    expect(pickFor('workspace', s, group)).toEqual({ model: 'fable', effort: 'max' })
  })
  it('never runs a project or thread chat on non-Claude providers', () => {
    for (const model of ['codex', 'astra', 'gemini', 'neon'] as const) {
      const s = { defaultModel: model, defaultEffort: 'high' as const, roleModels: {} }
      expect(pickFor('router', s).model).toBe('opus')
      expect(pickFor('thread', s).model).toBe('opus')
      expect(pickFor('workspace', s).model).toBe(model)
    }
  })
  it('keeps only known roles and values when saving', () => {
    const models = ['opus', 'sonnet'] as const
    const efforts = ['low', 'high'] as const
    expect(cleanRoleModels({ router: { model: 'sonnet', effort: 'turbo' }, thread: {}, nope: { model: 'opus' }, workspace: { effort: 'high' } }, models, efforts)).toEqual({ router: { model: 'sonnet' }, workspace: { effort: 'high' } })
    expect(cleanRoleModels(null, models, efforts)).toEqual({})
  })
})
