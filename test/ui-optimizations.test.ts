// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { mayChangeWorktree, useStore } from '../src/renderer/src/store'

describe('UI optimization helpers', () => {
  it('classifies read-only vs mutating tools for diff stat refreshes', () => {
    expect(mayChangeWorktree('Read')).toBe(false)
    expect(mayChangeWorktree('Glob')).toBe(false)
    expect(mayChangeWorktree('Grep')).toBe(false)
    expect(mayChangeWorktree('WebSearch')).toBe(false)
    expect(mayChangeWorktree('Edit')).toBe(true)
    expect(mayChangeWorktree('Write')).toBe(true)
    expect(mayChangeWorktree('Bash')).toBe(true)
    expect(mayChangeWorktree('mcp__custom__mutate')).toBe(true)
  })

  it('skips store stats updates when diff counts are unchanged', () => {
    useStore.getState().setStats('ws-eq', { additions: 10, deletions: 4, files: 2 })
    const before = useStore.getState().stats
    useStore.getState().setStats('ws-eq', { additions: 10, deletions: 4, files: 2 })
    expect(useStore.getState().stats).toBe(before)

    useStore.getState().setStats('ws-eq', { additions: 11, deletions: 4, files: 2 })
    expect(useStore.getState().stats).not.toBe(before)
    expect(useStore.getState().stats['ws-eq']).toEqual({ additions: 11, deletions: 4, files: 2 })
  })
})
