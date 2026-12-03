import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { WHATS_NEW, availableHighlights, highlightHistory, latestHighlights, markSeen, whatsNewOnLaunch, type WhatsNewEntry } from '../src/shared/whatsNew'

const entry = (version: string, id: string): WhatsNewEntry => ({ version, id, title: id, body: id, gif: `${id}.gif` })
const ENTRIES = [entry('0.5.0', 'c'), entry('0.4.1', 'a'), entry('0.4.1', 'b'), entry('0.6.0', 'd')]
const on = { fresh: false, enabled: true }
const ids = (list: WhatsNewEntry[]) => list.map((e) => e.id)

describe('whatsNewOnLaunch', () => {
  it('shows nothing on a fresh install and remembers the version and every highlight up to it', () => {
    const r = whatsNewOnLaunch({}, '0.5.0', { fresh: true, enabled: true }, ENTRIES)
    expect(r.pending).toEqual([])
    expect(r.save).toEqual({ lastSeenVersion: '0.5.0', seenHighlights: ['a', 'b', 'c'] })
  })

  it('a fresh install of a beta skips that release’s highlights too', () => {
    const r = whatsNewOnLaunch({}, '0.5.0-beta.3', { fresh: true, enabled: true }, ENTRIES)
    expect(r.pending).toEqual([])
    expect(r.save?.seenHighlights).toEqual(['a', 'b', 'c'])
  })

  it('shows every unseen highlight after lastSeen up to the current version, oldest first', () => {
    const r = whatsNewOnLaunch({ lastSeenVersion: '0.4.0', seenHighlights: [] }, '0.5.0', on, ENTRIES)
    expect(ids(r.pending)).toEqual(['a', 'b', 'c'])
    // Nothing is marked seen until the card is dismissed.
    expect(r.save).toBeUndefined()
  })

  it('stable to stable: only the versions in between', () => {
    const r = whatsNewOnLaunch({ lastSeenVersion: '0.4.1', seenHighlights: ['a', 'b'] }, '0.6.0', on, ENTRIES)
    expect(ids(r.pending)).toEqual(['c', 'd'])
  })

  it('skipped versions: every highlight between them goes in one card, oldest first, and Skip clears them all', () => {
    const entries = [entry('0.6.0', 'six'), entry('0.4.2', 'four-two'), entry('0.5.0', 'five-a'), entry('0.5.0', 'five-b'), entry('0.7.0', 'seven')]
    // From 0.4.1 straight to 0.6.0: 0.4.2 and 0.5.0 were never opened.
    const r = whatsNewOnLaunch({ lastSeenVersion: '0.4.1', seenHighlights: [] }, '0.6.0', on, entries)
    expect(ids(r.pending)).toEqual(['four-two', 'five-a', 'five-b', 'six'])
    // Skip (or Esc, or Got it on the last slide) marks the whole card seen.
    const seen = markSeen({ lastSeenVersion: '0.4.1' }, '0.6.0', r.pending)
    expect(whatsNewOnLaunch(seen, '0.6.0', on, entries).pending).toEqual([])
    // The next update only brings its own.
    expect(ids(whatsNewOnLaunch(seen, '0.7.0', on, entries).pending)).toEqual(['seven'])
  })

  it('betas count as their release, so a highlight added mid-cycle reaches the next beta', () => {
    const first = whatsNewOnLaunch({ lastSeenVersion: '0.4.0', seenHighlights: [] }, '0.4.1-beta.5', on, [entry('0.4.1', 'a')])
    expect(ids(first.pending)).toEqual(['a'])
    const seen = markSeen({ lastSeenVersion: '0.4.0' }, '0.4.1-beta.5', first.pending)
    const later = whatsNewOnLaunch(seen, '0.4.1-beta.9', on, [entry('0.4.1', 'a'), entry('0.4.1', 'b')])
    expect(ids(later.pending)).toEqual(['b'])
  })

  it('beta to the stable release doesn’t repeat what the beta showed', () => {
    const seen = markSeen({ lastSeenVersion: '0.4.0' }, '0.4.1-beta.9', [entry('0.4.1', 'a'), entry('0.4.1', 'b')])
    const r = whatsNewOnLaunch(seen, '0.4.1', on, ENTRIES)
    expect(r.pending).toEqual([])
    expect(r.save).toEqual({ lastSeenVersion: '0.4.1', seenHighlights: ['a', 'b'] })
  })

  it('a version with no highlights shows nothing and just records the version', () => {
    const r = whatsNewOnLaunch({ lastSeenVersion: '0.6.0', seenHighlights: ['a', 'b', 'c', 'd'] }, '0.6.1', on, ENTRIES)
    expect(r.pending).toEqual([])
    expect(r.save).toEqual({ lastSeenVersion: '0.6.1', seenHighlights: ['a', 'b', 'c', 'd'] })
  })

  it('the same version again writes nothing', () => {
    const r = whatsNewOnLaunch({ lastSeenVersion: '0.6.0', seenHighlights: ['a', 'b', 'c', 'd'] }, '0.6.0', on, ENTRIES)
    expect(r).toEqual({ pending: [], save: undefined })
  })

  it('a downgrade shows nothing newer and never lowers lastSeenVersion', () => {
    const r = whatsNewOnLaunch({ lastSeenVersion: '0.6.0', seenHighlights: ['a', 'b', 'c', 'd'] }, '0.1.0', on, ENTRIES)
    expect(r.pending).toEqual([])
    expect(r.save).toBeUndefined()
  })

  it('an existing install from before this feature (state but no lastSeenVersion) gets the highlights', () => {
    const r = whatsNewOnLaunch({}, '0.4.1', on, ENTRIES)
    expect(ids(r.pending)).toEqual(['a', 'b'])
  })

  it('with highlights off, marks them seen without showing', () => {
    const r = whatsNewOnLaunch({ lastSeenVersion: '0.4.0', seenHighlights: [] }, '0.5.0', { fresh: false, enabled: false }, ENTRIES)
    expect(r.pending).toEqual([])
    expect(r.save).toEqual({ lastSeenVersion: '0.5.0', seenHighlights: ['a', 'b', 'c'] })
  })
})

describe('markSeen', () => {
  it('adds the shown ids once and keeps the newest version', () => {
    expect(markSeen({ lastSeenVersion: '0.6.0', seenHighlights: ['a'] }, '0.5.0', [entry('0.4.1', 'a'), entry('0.5.0', 'c')])).toEqual({
      lastSeenVersion: '0.6.0',
      seenHighlights: ['a', 'c']
    })
  })
})

describe('availableHighlights and latestHighlights', () => {
  it('include only versions up to the running release', () => {
    expect(ids(availableHighlights('0.5.0-beta.1', ENTRIES))).toEqual(['a', 'b', 'c'])
    expect(ids(availableHighlights('0.4.0', ENTRIES))).toEqual([])
  })
  it('reopening shows the newest release that has highlights', () => {
    expect(ids(latestHighlights('0.5.3', ENTRIES))).toEqual(['c'])
    expect(ids(latestHighlights('0.4.1-beta.2', ENTRIES))).toEqual(['a', 'b'])
    expect(latestHighlights('0.1.0', ENTRIES)).toEqual([])
  })
})

describe('highlightHistory', () => {
  it('groups every highlight up to the running release, newest release first, in listed order within one', () => {
    const groups = highlightHistory('0.5.0-beta.4', ENTRIES)
    expect(groups.map((g) => [g.version, ids(g.entries)])).toEqual([
      ['0.5.0', ['c']],
      ['0.4.1', ['a', 'b']]
    ])
    expect(highlightHistory('0.4.0', ENTRIES)).toEqual([])
  })
})

describe('WHATS_NEW', () => {
  const dir = join(__dirname, '../src/renderer/src/assets/whats-new')
  it('has unique ids and release versions', () => {
    expect(new Set(WHATS_NEW.map((e) => e.id)).size).toBe(WHATS_NEW.length)
    for (const e of WHATS_NEW) expect(e.version).toMatch(/^\d+\.\d+\.\d+$/)
  })
  it('every GIF exists and stays under 2 MB', () => {
    for (const e of WHATS_NEW) {
      const file = join(dir, e.gif)
      expect(existsSync(file), e.gif).toBe(true)
      expect(statSync(file).size).toBeLessThan(2 * 1024 * 1024)
    }
  })
  it('every Show me target is a data-tour in the renderer', () => {
    const src = join(__dirname, '../src/renderer/src')
    const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(d, f.name)) : /\.tsx?$/.test(f.name) ? [join(d, f.name)] : []))
    const code = files(src).map((f) => readFileSync(f, 'utf8')).join('\n')
    for (const e of WHATS_NEW) if (e.target) expect(code, e.target).toContain(`data-tour="${e.target}"`)
  })
})
