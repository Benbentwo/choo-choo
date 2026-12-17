import { describe, it, expect } from 'vitest'
import { discussionReply, discussPrompt, isDiscussMessage, parseDraftReply } from '../src/shared/draftDiscussion'
import { commentText } from '../src/shared/prReview'
import { draftChanges, lessonsPrompt } from '../src/shared/reviewLessons'
import type { ChatItem } from '../src/shared/types'

describe('draft discussions', () => {
  it('tags the prompt with the draft id and includes the comment, lines and note', () => {
    const p = discussPrompt({ id: 'd1', turn: 't1', where: 'a.ts:3', text: 'Rename this', code: ['const x = 1'], note: 'We use short names here' })
    expect(isDiscussMessage(p)).toBe(true)
    expect(p).toContain('a.ts:3')
    expect(p).toContain('const x = 1')
    expect(p).toContain('We use short names here')
    expect(isDiscussMessage('Review the branch')).toBe(false)
  })

  it('reads a rewritten comment, including a suggestion with backticks in it', () => {
    const text = 'Fair point, softened it.\n\n```draft-comment\n{"message": "Consider `count` here.", "suggestion": "const count = 1\\n"}\n```'
    expect(parseDraftReply(text)).toEqual({ reply: 'Fair point, softened it.', update: { message: 'Consider `count` here.', suggestion: 'const count = 1' } })
  })

  it('supports 4-backtick fences, body alias, suggestion-only updates, and trailing prose', () => {
    const fenced = 'Updated.\n\n````draft-comment\n{"body": "Use code block", "suggestion": "```ts\\nconst x = 1\\n```"}\n````\n\nLet me know if you want tweaks.'
    expect(parseDraftReply(fenced)).toEqual({
      reply: 'Updated.\n\nLet me know if you want tweaks.',
      update: { message: 'Use code block', suggestion: '```ts\nconst x = 1\n```' }
    })
    const suggOnly = 'Just the fix:\n```draft-comment\n{"message": "", "suggestion": "const y = 2"}\n```'
    expect(parseDraftReply(suggOnly)).toEqual({ reply: 'Just the fix:', update: { message: '', suggestion: 'const y = 2' } })
  })

  it('keeps the comment when there is no block or it is broken', () => {
    expect(parseDraftReply('It stays: the null check matters.')).toEqual({ reply: 'It stays: the null check matters.' })
    expect(parseDraftReply('Hmm\n```draft-comment\nnot json\n```').update).toBeUndefined()
  })

  it('preserves a draft-comment block emitted in an earlier assistant item of the same turn', () => {
    const items: ChatItem[] = [
      { id: '1', kind: 'user', text: discussPrompt({ id: 'd1', turn: 't1', where: 'a.ts:1', text: 'old', note: 'soften' }), ts: 1 },
      { id: '2', kind: 'assistant', text: 'Softened it.\n\n```draft-comment\n{"message": "Soft version"}\n```', ts: 2 },
      { id: '3', kind: 'assistant', text: 'All set.', ts: 3 }
    ]
    const r = discussionReply(items, 'd1', 't1')
    expect(r.sent).toBe(true)
    expect(parseDraftReply(r.text!)).toEqual({ reply: 'Softened it.\n\nAll set.', update: { message: 'Soft version' } })
  })

  it('finds the answer to one turn, never an earlier turn\'s', () => {
    const items: ChatItem[] = [
      { id: '1', kind: 'user', text: discussPrompt({ id: 'd1', turn: 't1', where: 'a.ts:1', text: 'c', note: 'first' }), ts: 1 },
      { id: '2', kind: 'assistant', text: 'old answer', ts: 2 }
    ]
    // Turn 2 is waiting but its message isn't in the chat yet.
    expect(discussionReply(items, 'd1', 't2')).toEqual({ sent: false, text: null, followed: false })
    expect(discussionReply(items, 'd1', 't1')).toEqual({ sent: true, text: 'old answer', followed: true })
    items.push({ id: '3', kind: 'user', text: discussPrompt({ id: 'd1', turn: 't2', where: 'a.ts:1', text: 'c', note: 'second' }), ts: 3 })
    expect(discussionReply(items, 'd1', 't2')).toEqual({ sent: true, text: null, followed: false })
    items.push({ id: '4', kind: 'assistant', text: 'new answer', ts: 4 })
    expect(discussionReply(items, 'd1', 't2').text).toBe('new answer')
  })

  it('tells a turn that ended without an answer from one still starting', () => {
    const items: ChatItem[] = [
      { id: '1', kind: 'user', text: discussPrompt({ id: 'd1', turn: 't1', where: 'a.ts:1', text: 'c', note: 'n' }), ts: 1 },
      { id: '2', kind: 'note', text: 'Stopped', ts: 2 } as ChatItem
    ]
    expect(discussionReply(items, 'd1', 't1')).toEqual({ sent: true, text: null, followed: true })
  })

  it('passes what the person said to the lessons prompt', () => {
    const { changes } = draftChanges([{ file: 'a.ts', start: 3, end: 3, text: 'Nit: rename', aiText: 'Rename this', discussion: [{ who: 'you', text: 'Too strong for a nit' }, { who: 'agent', text: 'Softened' }] }], [])
    expect(changes[0]).toMatchObject({ kind: 'edited', said: ['Too strong for a nit'] })
    expect(lessonsPrompt(changes, 0, [])).toContain('Too strong for a nit')
  })
})

describe('commentText', () => {
  it('joins a message and a suggestion, or either alone', () => {
    expect(commentText('Fix', 'x')).toBe('Fix\n\n```suggestion\nx\n```')
    expect(commentText('  ', 'x\n')).toBe('```suggestion\nx\n```')
    expect(commentText('Fix ', null)).toBe('Fix')
    expect(commentText('Fix', '  ')).toBe('Fix')
  })
})
