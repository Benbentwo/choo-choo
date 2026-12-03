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

const tag = (id: string) => `[Draft comment discussion: ${id}]`

/** Whether a chat message is a draft discussion turn, so it isn't read as a new review. */
export function isDiscussMessage(text: string): boolean {
  return text.startsWith('[Draft comment discussion: ')
}

export function discussPrompt(d: { id: string; where: string; text: string; code?: string[]; note: string }): string {
  return [
    tag(d.id),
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

/** A reply split into what it says to the person and the comment it rewrote, if any. */
export function parseDraftReply(text: string): { reply: string; update?: { message: string; suggestion?: string } } {
  const at = text.lastIndexOf('```draft-comment')
  if (at < 0) return { reply: text.trim() }
  const reply = text.slice(0, at).trim()
  const rest = text.slice(at + '```draft-comment'.length)
  const end = rest.lastIndexOf('```')
  try {
    const data = JSON.parse(end >= 0 ? rest.slice(0, end) : rest)
    const message = typeof data?.message === 'string' ? data.message.trim() : ''
    if (!message) return { reply: reply || text.trim() }
    const suggestion = typeof data.suggestion === 'string' && data.suggestion.trim() ? data.suggestion.replace(/\n+$/, '') : undefined
    return { reply, update: { message, ...(suggestion !== undefined ? { suggestion } : {}) } }
  } catch {
    return { reply: text.trim() }
  }
}

/**
 * The review chat's answer to the latest discussion turn about draft `id`: the last assistant text after
 * that message, or null while there's none yet.
 */
export function discussionReply(items: ChatItem[], id: string): string | null {
  const t = tag(id)
  let from = -1
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind === 'user' && it.text.startsWith(t)) {
      from = i
      break
    }
  }
  if (from < 0) return null
  let last: string | null = null
  for (let i = from + 1; i < items.length; i++) {
    const it = items[i]
    if (it.kind === 'user') break
    if (it.kind === 'assistant' && it.text.trim()) last = it.text
  }
  return last
}
