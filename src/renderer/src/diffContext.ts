/** A row of a parsed unified diff (see parseDiff in components/DiffView). */
export interface DiffLine {
  kind: 'add' | 'del' | 'ctx' | 'hunk' | 'meta'
  text: string
  oldNo?: number
  newNo?: number
}

/** How many hidden lines one click on an expand arrow shows, as on GitHub. */
export const EXPAND_STEP = 20

/**
 * Unchanged lines the diff leaves out, as indexes into the whole-file diff: above each hunk (keyed by
 * the hunk row's index in the diff), and after the last one.
 */
export interface DiffGaps {
  above: Map<number, number[]>
  below: number[]
}

/**
 * The unchanged lines hidden between hunks, read from the same diff with the whole file as context
 * (`full`). A row of `lines` is found in `full` by its new line number, or its old one if removed.
 */
export function diffGaps(lines: DiffLine[], full: DiffLine[]): DiffGaps {
  const byNew = new Map<number, number>()
  const byOld = new Map<number, number>()
  full.forEach((l, i) => {
    if (l.kind === 'del' && l.oldNo != null) byOld.set(l.oldNo, i)
    else if ((l.kind === 'add' || l.kind === 'ctx') && l.newNo != null) byNew.set(l.newNo, i)
  })
  const at = (l: DiffLine) => (l.kind === 'del' ? byOld.get(l.oldNo!) : l.kind === 'add' || l.kind === 'ctx' ? byNew.get(l.newNo!) : undefined)
  const none: DiffGaps = { above: new Map(), below: [] }
  const ctxBetween = (from: number, to: number) => {
    const out: number[] = []
    for (let k = from; k < to; k++) if (full[k].kind === 'ctx') out.push(k)
    return out
  }
  const above = new Map<number, number[]>()
  const below: number[] = []
  if (!full.length) return none
  let prev = -1 // index in full of the last row shown so far
  let hunk = -1
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (l.kind === 'hunk') {
      hunk = i
      continue
    }
    if (l.kind === 'meta') continue
    const j = at(l)
    // The two diffs load separately; if the file changed in between they disagree, so show nothing rather than wrong lines.
    if (j == null || full[j].kind !== l.kind || full[j].text !== l.text) return none
    if (hunk >= 0) {
      above.set(hunk, ctxBetween(prev + 1, j))
      hunk = -1
    }
    prev = j
  }
  if (prev >= 0) below.push(...ctxBetween(prev + 1, full.length))
  return { above, below }
}

/** A hunk header's old-side start, which stays put while the worktree changes; used to key what's expanded. */
export function hunkKey(header: string): number {
  return Number(header.match(/^@@ -(\d+)/)?.[1] ?? 0)
}

/**
 * How many unchanged lines are hidden above each hunk, from the hunk headers alone (keyed by the hunk
 * row's index), so the arrows can show before the whole file is loaded.
 */
export function headerGaps(lines: DiffLine[]): Map<number, number> {
  const out = new Map<number, number>()
  let prevEnd = 0 // last old-side line covered so far
  lines.forEach((l, i) => {
    if (l.kind !== 'hunk') return
    const m = l.text.match(/^@@ -(\d+)(?:,(\d+))?/)
    if (!m) return
    const count = m[2] == null ? 1 : Number(m[2])
    // A hunk with no old lines (-12,0) sits after old line 12.
    const start = count === 0 ? Number(m[1]) + 1 : Number(m[1])
    out.set(i, Math.max(0, start - prevEnd - 1))
    prevEnd = start + count - 1
  })
  return out
}
