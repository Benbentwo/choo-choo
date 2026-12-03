import { describe, it, expect } from 'vitest'
import { expireWindow, graphedWindow, pace, paceText } from '../src/shared/limitPace'
import type { LimitWindow } from '../src/shared/types'

const H = 3600_000
const now = Date.UTC(2026, 10, 10, 12)
const win = (percent: number, history: { t: number; p: number }[] = []): LimitWindow => ({ key: 'k', label: '5h', percent, resetsAt: now + 2.5 * H, windowMs: 5 * H, history })

describe('pace', () => {
  it('is on track when usage is below an even spread', () => {
    const p = pace(win(30), now)!
    expect(p.expected).toBeCloseTo(50)
    expect(p.status).toBe('on-track')
    expect(paceText(win(30), p, now)).toMatch(/^On track/)
  })
  it('flags a rate that hits the cap before reset', () => {
    // 60% in the last hour of readings: 1%/minute, so the remaining 20% goes in 20 minutes.
    const w = win(80, [
      { t: now - H, p: 20 },
      { t: now, p: 80 }
    ])
    const p = pace(w, now)!
    expect(p.status).toBe('ahead')
    expect(p.hitsCapAt).toBe(now + 20 * 60_000)
    expect(paceText(w, p, now)).toMatch(/^Ahead of pace/)
  })
  it('needs a reset time and window length', () => {
    expect(pace({ key: 'k', label: 'x', percent: 5 }, now)).toBeNull()
  })
})

describe('expireWindow', () => {
  it('leaves a window that has not reset yet alone', () => {
    const w = win(99, [{ t: now - H, p: 90 }])
    expect(expireWindow(w, now)).toBe(w)
  })
  it('turns a window past its reset time into an empty one with no graph', () => {
    const w = win(99, [{ t: now - H, p: 90 }])
    const e = expireWindow(w, w.resetsAt! + 1000)
    expect(e.percent).toBe(0)
    expect(e.history).toEqual([])
    expect(e.resetsAt).toBeUndefined()
    expect(pace(e, w.resetsAt! + 1000)).toBeNull()
  })
})

describe('graphedWindow', () => {
  const week: LimitWindow = { key: 'w', label: 'Week', percent: 40, resetsAt: now + 3 * 24 * H, windowMs: 7 * 24 * H, history: [{ t: now - H, p: 38 }] }
  it('graphs the first window with timing', () => {
    const g = graphedWindow([win(30), week], now)!
    expect(g.w.label).toBe('5h')
    expect(g.idle).toBe(false)
  })
  it('keeps graphing a 5h window that has reset, empty, instead of switching to the full week', () => {
    const reset: LimitWindow = { key: 'k', label: '5h', percent: 0, windowMs: 5 * H }
    const g = graphedWindow([reset, week], now)!
    expect(g.w.label).toBe('5h')
    expect(g.idle).toBe(true)
    expect(g.w.history).toEqual([])
    expect(g.p.start).toBe(now)
  })
  it('treats a window past its reset time the same way', () => {
    const w = win(99, [{ t: now - H, p: 90 }])
    const t = w.resetsAt! + 1000
    const g = graphedWindow([expireWindow(w, t), week], t)!
    expect(g.idle).toBe(true)
    expect(g.w.percent).toBe(0)
  })
  it('falls through to the next window when the first has usage but no reset time', () => {
    const g = graphedWindow([{ key: 'k', label: '5h', percent: 5, windowMs: 5 * H }, week], now)!
    expect(g.w.label).toBe('Week')
  })
})
