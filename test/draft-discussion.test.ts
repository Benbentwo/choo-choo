import { describe, it, expect } from 'vitest'
import { discussionReply, discussPrompt, isDiscussMessage, parseDraftReply } from '../src/shared/draftDiscussion'
import { commentText } from '../src/shared/prReview'
import { draftChanges, lessonsPrompt } from '../src/shared/reviewLessons'
import type { ChatItem } from '../src/shared/types'

describe('draft discussions', () => {
  it('tags the prompt with the draft id and includes the comment, lines and note', () => {
    const p = discussPrompt({ id: 'd1', where: 'a.ts:3', text: 'Rename this', code: ['const x = 1'], note: 'We use short names here' })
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

  it('keeps the comment when there is no block or it is broken', () => {
    expect(parseDraftReply('It stays: the null check matters.')).toEqual({ reply: 'It stays: the null check matters.' })
    expect(parseDraftReply('Hmm\n```draft-comment\nnot json\n```').update).toBeUndefined()
  })

  it('finds the answer to the latest turn about a draft', () => {
    const items: ChatItem[] = [
      { id: '1', kind: 'user', text: '[Draft comment discussion: d1]\nfirst', ts: 1 },
      { id: '2', kind: 'assistant', text: 'old answer', ts: 2 },
      { id: '3', kind: 'user', text: '[Draft comment discussion: d1]\nsecond', ts: 3 }
    ]
    expect(discussionReply(items, 'd1')).toBeNull()
    items.push({ id: '4', kind: 'assistant', text: 'new answer', ts: 4 })
    expect(discussionReply(items, 'd1')).toBe('new answer')
    expect(discussionReply(items, 'other')).toBeNull()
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
