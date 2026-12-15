import { describe, it, expect } from 'vitest'
import { CACHE_IDLE_MS, FRESH_SESSION_MIN_TOKENS, HANDOFF_REPORT, MAX_BATCH_WAIT_MS, freshSessionDue, holdUpdate, sessionRecap, memoryHash, memoryTurnPrefix, withHandoffReport } from '../src/shared/usageSavings'
import { orchestrationSplit, type UsageMsg } from '../src/shared/usageHistory'

describe('handoff report', () => {
  it('asks the workspace to end with a short report', () => {
    const t = withHandoffReport('Fix the login bug.\n\n')
    expect(t.startsWith('Fix the login bug.\n\n')).toBe(true)
    expect(t.endsWith(HANDOFF_REPORT)).toBe(true)
    expect(HANDOFF_REPORT).toContain('pull request link')
  })
})

describe('memory with the turn', () => {
  it('sends memory to a new session and when it changed, not otherwise', () => {
    const first = memoryTurnPrefix({ memory: '- small PRs', path: '/m.md', newSession: true })
    expect(first.prefix).toContain('- small PRs')
    expect(first.prefix).toContain('<project-memory path="/m.md">')
    expect(memoryTurnPrefix({ memory: '- small PRs', path: '/m.md', lastHash: first.hash, newSession: false }).prefix).toBeUndefined()
    expect(memoryTurnPrefix({ memory: '- small PRs', path: '/m.md', lastHash: first.hash, newSession: true }).prefix).toBeDefined()
    expect(memoryTurnPrefix({ memory: '- big PRs', path: '/m.md', lastHash: first.hash, newSession: false }).prefix).toContain('- big PRs')
    expect(memoryTurnPrefix({ memory: '', path: '/m.md', newSession: true }).prefix).toContain('(empty)')
  })
  it('hashes stably and tells versions apart', () => {
    expect(memoryHash('abc')).toBe(memoryHash('abc'))
    expect(memoryHash('abc')).not.toBe(memoryHash('abd'))
  })
})

describe('one update per batch', () => {
  const now = 1_000_000_000
  it('holds a finished workspace while others for the same chat still run', () => {
    expect(holdUpdate({ finished: [{ state: 'finished', at: now }], othersRunning: 2, now })).toEqual({ hold: true, recheckInMs: MAX_BATCH_WAIT_MS })
  })
  it('sends right away when nothing else runs, on an error, or after the longest wait', () => {
    expect(holdUpdate({ finished: [{ state: 'finished', at: now }], othersRunning: 0, now }).hold).toBe(false)
    expect(holdUpdate({ finished: [{ state: 'finished', at: now }, { state: 'error', at: now }], othersRunning: 1, now }).hold).toBe(false)
    expect(holdUpdate({ finished: [{ state: 'finished', at: now - MAX_BATCH_WAIT_MS }], othersRunning: 1, now }).hold).toBe(false)
    expect(holdUpdate({ finished: [], othersRunning: 1, now }).hold).toBe(false)
  })
})

describe('project work in the usage page', () => {
  const m = (s: string, o: Partial<UsageMsg> = {}): UsageMsg => ({ t: 0, id: s + Math.random(), s, m: 'claude-opus-5-5', i: 0, cw: 0, cr: 0, o: 1000, ...o })
  it('splits orchestrated work by role and measures cache writes in threads', () => {
    const roles: Record<string, 'router' | 'thread' | 'workspace'> = { r: 'router', t: 'thread', w: 'workspace' }
    const msgs = [m('r'), m('t', { o: 0, cw: 1_000_000 }), m('t'), m('w'), m('w'), m('x')]
    const total = msgs.reduce((a, x) => a + (x.o * 20 + x.cw * 5) / 1e6, 0)
    const split = orchestrationSplit(msgs, (x) => roles[x.s], total)!
    expect(split.parts.map((p) => p.role)).toEqual(['router', 'thread', 'workspace'])
    expect(split.parts.reduce((a, p) => a + p.share, 0)).toBeCloseTo(1)
    // The thread wrote $5 of cache; router and thread used $5.04 in all.
    expect(split.cacheWriteShare).toBeCloseTo(5 / 5.04, 3)
    expect(split.shareOfAll).toBeCloseTo(split.cost / total)
    expect(orchestrationSplit([m('x')], () => undefined, 1)).toBeUndefined()
  })
})

describe('fresh session for idle orchestrator chats', () => {
  it('starts fresh only when the cache has expired and the conversation is long', () => {
    expect(freshSessionDue({ idleMs: CACHE_IDLE_MS, contextTokens: FRESH_SESSION_MIN_TOKENS })).toBe(true)
    expect(freshSessionDue({ idleMs: CACHE_IDLE_MS - 1, contextTokens: 200_000 })).toBe(false)
    expect(freshSessionDue({ idleMs: 3 * CACHE_IDLE_MS, contextTokens: 10_000 })).toBe(false)
    expect(freshSessionDue({ idleMs: 3 * CACHE_IDLE_MS, contextTokens: null })).toBe(false)
  })
  it('recaps the latest messages, oldest first, without tool calls, within a size', () => {
    const items = [
      { kind: 'user', text: 'Start the onboarding work' },
      { kind: 'tool', text: 'ignored' },
      { kind: 'assistant', text: 'Started a workspace.' },
      { kind: 'note', text: 'ignored' },
      { kind: 'user', text: 'x'.repeat(5000) },
      { kind: 'assistant', text: 'Done, PR is up.' }
    ]
    const r = sessionRecap({ title: 'Launch "v2" onboarding', items })
    expect(r).toContain('<earlier-conversation title="Launch \'v2\' onboarding">')
    expect(r.indexOf('Message: Start the onboarding work')).toBeLessThan(r.indexOf('You: Done, PR is up.'))
    expect(r).not.toContain('ignored')
    expect(r).toContain('x'.repeat(1500) + '…')
    const short = sessionRecap({ title: 't', items, maxChars: 40 })
    expect(short).toContain('You: Done, PR is up.')
    expect(short).not.toContain('Start the onboarding work')
    expect(sessionRecap({ title: 't', items: [] })).toContain('(no messages)')
  })
})
