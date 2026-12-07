import type { ChatItem } from './types'

/**
 * The plan an ExitPlanMode card shows. Claude Code fills `plan` from the plan file. When the agent
 * couldn't write that file, the call comes with no plan, and the agent wrote the plan in the chat
 * instead: use what it said since the person's last message.
 */
export function planTextOf(items: ChatItem[], planItemId: string): string {
  const at = items.findIndex((x) => x.id === planItemId)
  if (at < 0) return ''
  const item = items[at]
  const given = item.kind === 'tool' ? String((item.input as { plan?: unknown } | undefined)?.plan ?? '').trim() : ''
  if (given) return given
  const said: string[] = []
  for (let i = at - 1; i >= 0; i--) {
    const x = items[i]
    if (x.kind === 'user') break
    if (x.kind === 'tool' && x.name === 'ExitPlanMode') break
    if (x.kind === 'assistant' && x.text.trim()) said.unshift(x.text.trim())
  }
  return said.join('\n\n')
}

/**
 * A whole-file line diff of two versions of a plan, as the rows the Markdown diff view draws
 * (every line of both versions, numbered from 1). Plans are short, so a plain LCS table is fine.
 */
export function lineDiffRows(before: string, after: string): { kind: 'add' | 'del' | 'ctx'; text: string; oldNo?: number; newNo?: number }[] {
  const a = before.split('\n')
  const b = after.split('\n')
  // Past this size skip the table: show the old version removed and the new one added.
  if (a.length * b.length > 4_000_000) {
    return [...a.map((text, i) => ({ kind: 'del' as const, text, oldNo: i + 1 })), ...b.map((text, i) => ({ kind: 'add' as const, text, newNo: i + 1 }))]
  }
  const n = a.length
  const m = b.length
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const rows: ReturnType<typeof lineDiffRows> = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) rows.push({ kind: 'ctx', text: a[i], oldNo: ++i, newNo: ++j })
    else if (j < m && (i === n || lcs[i][j + 1] >= lcs[i + 1][j])) rows.push({ kind: 'add', text: b[j], newNo: ++j })
    else rows.push({ kind: 'del', text: a[i], oldNo: ++i })
  }
  return rows
}

/** The plan cards in a chat, oldest first, each with the text it showed: the plan's versions. */
export function planVersions(items: ChatItem[]): { id: string; ts: number; text: string }[] {
  return items
    .filter((x) => x.kind === 'tool' && x.name === 'ExitPlanMode')
    .map((x) => ({ id: x.id, ts: x.ts, text: planTextOf(items, x.id) }))
    .filter((v) => v.text)
}

/** A comment the person left on a section of the plan document. `quote` is the section's Markdown. */
export interface PlanComment {
  id: string
  quote: string
  start: number
  end: number
  text: string
}

const QUOTE_LINES = 12

/**
 * Where a comment sits in the plan as it is now: the run of blocks whose sources, joined, are its quote
 * (one block, or several picked with Shift). `last` is the block to show the comment under. Null once the
 * section has changed.
 */
export function planCommentSpot(blocks: { source: string; start: number; end: number }[], quote: string): { last: number; start: number; end: number } | null {
  for (let i = 0; i < blocks.length; i++) {
    let joined = ''
    for (let j = i; j < blocks.length && joined.length < quote.length; j++) {
      joined = joined ? `${joined}\n\n${blocks[j].source}` : blocks[j].source
      if (joined === quote) return { last: j, start: blocks[i].start, end: blocks[j].end }
    }
  }
  return null
}

/** What Send comments sends: each commented section quoted, with the comment under it, then a request to revise. */
export function planCommentsMessage(comments: PlanComment[], file: string | null): string {
  const parts = comments.map((c) => {
    const lines = c.quote.split('\n')
    const shown = lines.length > QUOTE_LINES ? [...lines.slice(0, QUOTE_LINES), '…'] : lines
    const where = c.start === c.end ? `line ${c.start}` : `lines ${c.start}–${c.end}`
    return `On ${where}:\n${shown.map((l) => `> ${l}`.trimEnd()).join('\n')}\n\n${c.text.trim()}`
  })
  const target = file ? `the plan file (${file})` : 'the plan'
  return `I left comments on sections of the plan.\n\n${parts.join('\n\n---\n\n')}\n\nRevise ${target} to address them and present it again.`
}

/** What Approve and build sends. `editedFile`: the person changed the plan file after Claude presented it. */
export function approveMessage(editedFile: string | null): string {
  return editedFile
    ? `The plan is approved with my edits. Read ${editedFile} again first: I changed it after you presented it. Then go ahead and implement it.`
    : 'The plan is approved. Go ahead and implement it.'
}
