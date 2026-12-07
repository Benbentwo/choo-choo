import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ChatItem } from '@shared/types'
import { isPlanFile, planFileOf, planFilesOnlyHook, plansDir, writePlanFile } from '../src/main/plans'
import { approveMessage, lineDiffRows, planCommentSpot, planCommentsMessage, planTextOf, planVersions } from '@shared/plans'

const root = mkdtempSync(join(tmpdir(), 'plans-'))
const dir = join(root, 'plans')
mkdirSync(dir)
const outside = join(root, 'elsewhere')
mkdirSync(outside)
symlinkSync(outside, join(dir, 'link'))

describe('plan files', () => {
  it('lives under the Claude config dir', () => {
    expect(plansDir({ CLAUDE_CONFIG_DIR: '/c' })).toBe(join('/c', 'plans'))
    expect(plansDir({})).toMatch(/\.claude[\\/]plans$/)
  })

  it('accepts Markdown files inside the plans folder only', () => {
    expect(isPlanFile(join(dir, 'a.md'), dir)).toBe(true)
    expect(isPlanFile(join(dir, 'sub/a.md'), dir)).toBe(true)
    expect(isPlanFile(join(dir, 'a.txt'), dir)).toBe(false)
    expect(isPlanFile(join(dir, '../a.md'), dir)).toBe(false)
    expect(isPlanFile(join(outside, 'a.md'), dir)).toBe(false)
    expect(isPlanFile('a.md', dir)).toBe(false)
    expect(isPlanFile(undefined, dir)).toBe(false)
  })

  it('refuses a path that leads out through a symlink', () => {
    expect(isPlanFile(join(dir, 'link/a.md'), dir)).toBe(false)
    expect(() => writePlanFile(join(dir, 'link/a.md'), 'x', dir)).toThrow()
  })
})

describe('planFilesOnlyHook', () => {
  const run = (tool_name: string, tool_input: unknown) => planFilesOnlyHook(dir).PreToolUse[0].hooks[0]({ tool_name, tool_input })
  const denied = async (p: Promise<object>) => ((await p) as { hookSpecificOutput?: { permissionDecision?: string } }).hookSpecificOutput?.permissionDecision === 'deny'

  it('lets the plan file through and leaves the decision to Claude Code', async () => {
    expect(await run('Write', { file_path: join(dir, 'p.md') })).toEqual({})
    expect(await run('Edit', { file_path: join(dir, 'p.md') })).toEqual({})
  })

  it('denies edits anywhere else', async () => {
    expect(await denied(run('Write', { file_path: join(outside, 'x.ts') }))).toBe(true)
    expect(await denied(run('MultiEdit', { file_path: join(dir, '../x.md') }))).toBe(true)
    expect(await denied(run('NotebookEdit', { notebook_path: join(dir, 'n.md') }))).toBe(true)
    expect(await denied(run('Write', {}))).toBe(true)
  })

  it('ignores other tools', async () => {
    expect(await run('Read', { file_path: '/etc/hosts' })).toEqual({})
  })

  it('matches every edit tool', () => {
    expect(planFilesOnlyHook(dir).PreToolUse[0].matcher.split('|').sort()).toEqual(['Edit', 'MultiEdit', 'NotebookEdit', 'Write'])
  })
})

const tool = (id: string, name: string, input: unknown, ts = 0): ChatItem => ({ id, kind: 'tool', name, input, ts })
const said = (id: string, text: string): ChatItem => ({ id, kind: 'assistant', text, ts: 0 })
const user = (id: string, text: string): ChatItem => ({ id, kind: 'user', text, ts: 0 })

describe('planFileOf', () => {
  it('finds the last plan file written, edited or presented', () => {
    const p1 = join(dir, 'one.md')
    const p2 = join(dir, 'two.md')
    expect(planFileOf([tool('a', 'Write', { file_path: p1 }), tool('b', 'Write', { file_path: join(outside, 'x.md') })], dir)).toBe(p1)
    expect(planFileOf([tool('a', 'Write', { file_path: p1 }), tool('b', 'ExitPlanMode', { plan: 'x', planFilePath: p2 })], dir)).toBe(p2)
    expect(planFileOf([said('a', 'hi')], dir)).toBeUndefined()
    expect(planFileOf([tool('a', 'Write', { file_path: p1 }), { ...tool('b', 'Write', { file_path: p2 }), isError: true } as ChatItem], dir)).toBe(p1)
  })
})

describe('planTextOf', () => {
  it('uses the plan Claude Code filled in', () => {
    const items = [said('a', 'ignored'), tool('p', 'ExitPlanMode', { plan: ' The plan ' })]
    expect(planTextOf(items, 'p')).toBe('The plan')
  })

  it('falls back to what the agent said since the last message when the call has no plan', () => {
    const items = [user('u0', 'old'), said('a0', 'before'), user('u', 'plan it'), said('a', "I couldn't save the plan file"), tool('w', 'Write', {}), said('b', '## Plan\n- step'), tool('p', 'ExitPlanMode', {})]
    expect(planTextOf(items, 'p')).toBe("I couldn't save the plan file\n\n## Plan\n- step")
  })

  it('stops at the previous plan card', () => {
    const items = [said('a', 'first'), tool('p1', 'ExitPlanMode', {}), said('b', 'second'), tool('p2', 'ExitPlanMode', {})]
    expect(planTextOf(items, 'p2')).toBe('second')
    expect(planTextOf(items, 'missing')).toBe('')
  })

  it('lists each plan card as a version and skips empty ones', () => {
    const items = [tool('p0', 'ExitPlanMode', {}), said('a', 'v1'), tool('p1', 'ExitPlanMode', {}), tool('p2', 'ExitPlanMode', { plan: 'v2' })]
    expect(planVersions(items).map((v) => [v.id, v.text])).toEqual([
      ['p1', 'v1'],
      ['p2', 'v2']
    ])
  })
})

describe('lineDiffRows', () => {
  it('marks added, removed and kept lines with both numberings', () => {
    expect(lineDiffRows('a\nb\nc', 'a\nc\nd')).toEqual([
      { kind: 'ctx', text: 'a', oldNo: 1, newNo: 1 },
      { kind: 'del', text: 'b', oldNo: 2 },
      { kind: 'ctx', text: 'c', oldNo: 3, newNo: 2 },
      { kind: 'add', text: 'd', newNo: 3 }
    ])
  })

  it('keeps every line of both versions', () => {
    const rows = lineDiffRows('x\ny', 'y\nz\nx')
    expect(rows.filter((r) => r.kind !== 'add').map((r) => r.text)).toEqual(['x', 'y'])
    expect(rows.filter((r) => r.kind !== 'del').map((r) => r.text)).toEqual(['y', 'z', 'x'])
  })
})

describe('planCommentsMessage', () => {
  it('quotes every line of each section and asks for a revision', () => {
    const msg = planCommentsMessage(
      [
        { id: 'a', quote: '- Ship the v2 onboarding flow\n- Track sign-ups', start: 3, end: 4, text: 'Split these into two phases. ' },
        { id: 'b', quote: '## Rollout', start: 9, end: 9, text: 'Add a feature flag' }
      ],
      '/p/plan.md'
    )
    expect(msg).toContain('On lines 3–4:\n> - Ship the v2 onboarding flow\n> - Track sign-ups\n\nSplit these into two phases.')
    expect(msg).toContain('On line 9:\n> ## Rollout\n\nAdd a feature flag')
    expect(msg).toContain('Revise the plan file (/p/plan.md)')
  })

  it('cuts long sections short', () => {
    const quote = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')
    const msg = planCommentsMessage([{ id: 'a', quote, start: 1, end: 30, text: 'Too long' }], null)
    expect(msg).toContain('> line 11\n> …')
    expect(msg).not.toContain('line 12')
    expect(msg).toContain('Revise the plan to')
  })
})

describe('planCommentSpot', () => {
  const blocks = [
    { source: '# Plan', start: 1, end: 1 },
    { source: '## Steps', start: 3, end: 3 },
    { source: '1. Ship the v2 onboarding flow\n2. Track sign-ups', start: 5, end: 6 },
    { source: '## Rollout', start: 8, end: 8 }
  ]
  it('finds a single section and a Shift-picked run of sections', () => {
    expect(planCommentSpot(blocks, '## Rollout')).toEqual({ last: 3, start: 8, end: 8 })
    expect(planCommentSpot(blocks, '## Steps\n\n1. Ship the v2 onboarding flow\n2. Track sign-ups')).toEqual({ last: 2, start: 3, end: 6 })
  })
  it('is null once the section has changed', () => {
    expect(planCommentSpot(blocks, '## Launch')).toBeNull()
  })
})

describe('approveMessage', () => {
  it('asks Claude to re-read the plan only when the person edited it', () => {
    expect(approveMessage(null)).toBe('The plan is approved. Go ahead and implement it.')
    expect(approveMessage('/p/plan.md')).toContain('Read /p/plan.md again')
  })
})

