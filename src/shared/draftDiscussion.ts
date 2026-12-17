import type { ChatItem } from './types'

/**
 * Talking an AI-drafted review comment over with the review chat that wrote it. The person's note goes
 * to that chat tagged with the draft's id; the reply answers them and, when the comment should change,
 * ends with a ```draft-comment block holding the new comment as JSON.
 */

/** One turn of a discussion, as kept on the draft. */
export interface DiscussionTurn {
  who: 'you' | 'agent'
  text: string
}

/** Each turn has its own id, so an earlier turn's answer is never taken for this one's. */
const tag = (id: string, turn: string) => `[Draft comment discussion: ${id} ${turn}]`

/** Whether a chat message is a draft discussion turn, so it isn't read as a new review. */
export function isDiscussMessage(text: string): boolean {
  return text.startsWith('[Draft comment discussion: ')
}

export function discussPrompt(d: { id: string; turn: string; where: string; text: string; code?: string[]; note: string }): string {
  return [
    tag(d.id, d.turn),
    `I want to talk over your draft review comment on ${d.where}.`,
    '',
    'The comment as it stands:',
    '<draft-comment>',
    d.text,
    '</draft-comment>',
    ...(d.code?.length ? ['', 'The lines it is on:', '<lines>', d.code.join('\n'), '</lines>'] : []),
    '',
    'What I say:',
    '<note>',
    d.note,
    '</note>',
    '',
    'Answer me briefly. Still only draft: do not change files or post to GitHub.',
    'If the comment should change, end your reply with a ```draft-comment block holding JSON {"message": "the new comment", "suggestion": "the exact replacement code for its lines"} (leave "suggestion" out when no exact change applies). Leave the block out when the comment should stay as it is.'
  ].join('\n')
}

/** Matches a fenced ```draft-comment block with 3+ backticks and a matching closing fence. */
const DRAFT_BLOCK = /(^|\r?\n)(`{3,})draft-comment[ \t]*\r?\n([\s\S]*?)(?:\r?\n\2[ \t]*(?=\r?\n|$)|$)/g

/** A reply split into what it says to the person and the comment it rewrote, if any. */
export function parseDraftReply(text: string): { reply: string; update?: { message: string; suggestion?: string } } {
  const matches = [...text.matchAll(DRAFT_BLOCK)]
  const last = matches.at(-1)
  if (!last || last.index === undefined) return { reply: text.trim() }
  const start = last.index + last[1].length
  const end = last.index + last[0].length
  const before = text.slice(0, start).trim()
  const after = text.slice(end).trim()
  const reply = [before, after].filter(Boolean).join('\n\n')
  try {
    const data = JSON.parse(last[3])
    const rawMsg = typeof data?.message === 'string' ? data.message : typeof data?.body === 'string' ? data.body : ''
    const message = rawMsg.trim()
    const suggestion = typeof data?.suggestion === 'string' && data.suggestion.trim() ? data.suggestion.replace(/\n+$/, '') : undefined
    if (!message && suggestion === undefined) return { reply: reply || text.trim() }
    return { reply, update: { message, ...(suggestion !== undefined ? { suggestion } : {}) } }
  } catch {
    return { reply: text.trim() }
  }
}

/**
 * Where the review chat is with one discussion turn: its message not in the chat yet (`sent` false), and
 * once it is, the assistant text after it (null: none yet) and whether anything at all followed it.
 * Combines multi-part assistant replies in the same turn so a ```draft-comment block emitted before a
 * closing note is never lost.
 */
export function discussionReply(items: ChatItem[], id: string, turn: string): { sent: boolean; text: string | null; followed: boolean } {
  const t = tag(id, turn)
  const from = items.findIndex((it) => it.kind === 'user' && it.text.startsWith(t))
  if (from < 0) return { sent: false, text: null, followed: false }
  const parts: string[] = []
  let i = from + 1
  for (; i < items.length; i++) {
    const it = items[i]
    if (it.kind === 'user') break
    if (it.kind === 'assistant' && it.text.trim()) parts.push(it.text.trim())
  }
  if (!parts.length) return { sent: true, text: null, followed: i > from + 1 }
  // Keep every assistant message in the turn when an earlier one holds a ```draft-comment block;
  // otherwise use the final assistant message as before.
  const hasEarlierBlock = parts.slice(0, -1).some((p) => p.includes('draft-comment'))
  return { sent: true, text: hasEarlierBlock ? parts.join('\n\n') : parts.at(-1)!, followed: i > from + 1 }
}
