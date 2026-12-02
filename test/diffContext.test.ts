import { describe, it, expect } from 'vitest'
import { parseDiff } from '../src/renderer/src/components/DiffView'
import { diffGaps, headerGaps, hunkKey } from '../src/renderer/src/diffContext'

const file = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`)
/** A unified diff of `file` with the `changed` lines edited, `ctx` lines of context. */
function diffOf(changed: number[], ctx: number): string {
  const out = ['diff --git a/x b/x', '--- a/x', '+++ b/x']
  const groups: number[][] = []
  for (const c of changed) {
    const g = groups[groups.length - 1]
    if (g && c - g[g.length - 1] <= ctx * 2) g.push(c)
    else groups.push([c])
  }
  for (const g of groups) {
    const from = Math.max(1, g[0] - ctx)
    const to = Math.min(file.length, g[g.length - 1] + ctx)
    out.push(`@@ -${from},${to - from + 1} +${from},${to - from + 1} @@`)
    for (let n = from; n <= to; n++) {
      if (g.includes(n)) out.push(`-${file[n - 1]}`, `+${file[n - 1]} changed`)
      else out.push(` ${file[n - 1]}`)
    }
  }
  return out.join('\n') + '\n'
}

describe('diffGaps', () => {
  it('finds the hidden lines above each hunk and after the last', () => {
    const lines = parseDiff(diffOf([15, 30], 3))
    const full = parseDiff(diffOf([15, 30], 1000))
    const g = diffGaps(lines, full)
    const hunks = lines.flatMap((l, i) => (l.kind === 'hunk' ? [i] : []))
    expect(hunks).toHaveLength(2)
    expect(g.above.get(hunks[0])!.map((k) => full[k].newNo)).toEqual(Array.from({ length: 11 }, (_, i) => i + 1))
    expect(g.above.get(hunks[1])!.map((k) => full[k].newNo)).toEqual(Array.from({ length: 8 }, (_, i) => i + 19))
    expect(g.below.map((k) => full[k].newNo)).toEqual(Array.from({ length: 7 }, (_, i) => i + 34))
    expect([...g.above.values()].flat().every((k) => full[k].kind === 'ctx')).toBe(true)
  })

  it('has nothing hidden when the hunk is the whole file', () => {
    const lines = parseDiff(diffOf([2], 1000))
    const g = diffGaps(lines, lines)
    expect([...g.above.values()].flat()).toEqual([])
    expect(g.below).toEqual([])
  })

  it('keeps old and new numbers apart after a hunk that adds lines', () => {
    // Line 10 gains two lines after it; 20 lines in all, 3 lines of context.
    const old = Array.from({ length: 20 }, (_, i) => `l${i + 1}`)
    const body = (ctx: number) => {
      const from = Math.max(1, 10 - ctx)
      const to = Math.min(20, 10 + ctx)
      const rows = [`@@ -${from},${to - from + 1} +${from},${to - from + 3} @@`]
      for (let n = from; n <= to; n++) {
        rows.push(` ${old[n - 1]}`)
        if (n === 10) rows.push('+new a', '+new b')
      }
      return ['--- a/x', '+++ b/x', ...rows].join('\n')
    }
    const lines = parseDiff(body(3))
    const full = parseDiff(body(1000))
    const g = diffGaps(lines, full)
    expect(g.above.get(0)!.map((k) => [full[k].oldNo, full[k].newNo])).toEqual(Array.from({ length: 6 }, (_, i) => [i + 1, i + 1]))
    expect(g.below.map((k) => [full[k].oldNo, full[k].newNo])).toEqual(Array.from({ length: 7 }, (_, i) => [i + 14, i + 16]))
    expect(g.below.map((k) => full[k].text)).toEqual(old.slice(13))
  })

  it('shows nothing when the two diffs disagree', () => {
    const lines = parseDiff(diffOf([15], 3))
    const full = parseDiff(diffOf([15], 1000).replace('line 14', 'line 14 edited'))
    const g = diffGaps(lines, full)
    expect(g.above.size).toBe(0)
    expect(g.below).toEqual([])
  })

  it('has no gaps before the whole-file diff loads', () => {
    const g = diffGaps(parseDiff(diffOf([15], 3)), [])
    expect(g.above.size).toBe(0)
    expect(g.below).toEqual([])
  })
})

describe('headerGaps', () => {
  it('counts the lines hidden above each hunk from the headers', () => {
    const lines = parseDiff(diffOf([15, 30], 3))
    const hunks = lines.flatMap((l, i) => (l.kind === 'hunk' ? [i] : []))
    const g = headerGaps(lines)
    expect(g.get(hunks[0])).toBe(11)
    expect(g.get(hunks[1])).toBe(8)
    expect(hunkKey(lines[hunks[1]].text)).toBe(27)
  })
  it('reads a hunk with no old lines as sitting after its line', () => {
    const lines = parseDiff(['@@ -12,0 +13,2 @@', '+a', '+b'].join('\n'))
    expect(headerGaps(lines).get(0)).toBe(12)
  })
})
