import { describe, it, expect } from 'vitest'
import { preparedReviewPayload, preparedText, suggestionBlock, type PrDiffTarget, type PreparedComment } from '../src/shared/prReview'

const target: PrDiffTarget = { lines: { 'a.ts': { new: [3, 4, 5, 6, 10], old: [] }, 'dirty.ts': { new: [1], old: [] } }, headMatches: true, dirty: ['dirty.ts'], head: 'abc' }
const c = (id: string, over: Partial<PreparedComment>): PreparedComment => ({ id, file: 'a.ts', line: 3, severity: 'medium', message: 'Fix it', ...over })

describe('preparedReviewPayload', () => {
  it('posts one COMMENT review with suggestions and ranges on the right side', () => {
    const r = preparedReviewPayload([c('1', { startLine: 3, line: 5, suggestion: 'a()\nb()' }), c('2', { line: 10 })], target, 'abc')
    expect(r.inline).toEqual(['1', '2'])
    expect(r.inBody).toEqual([])
    expect(r.payload).toEqual({
      commit_id: 'abc',
      event: 'COMMENT',
      body: '',
      comments: [
        { path: 'a.ts', body: 'Fix it\n\n```suggestion\na()\nb()\n```', line: 5, side: 'RIGHT', start_line: 3, start_side: 'RIGHT' },
        { path: 'a.ts', body: 'Fix it', line: 10, side: 'RIGHT' }
      ]
    })
  })
  it('moves comments GitHub would refuse into the review body instead of failing the post', () => {
    const r = preparedReviewPayload(
      [c('in', {}), c('gap', { startLine: 6, line: 10 }), c('other', { file: 'b.ts' }), c('dirty', { file: 'dirty.ts', line: 1 }), c('noline', { line: undefined, suggestion: 'x' })],
      target
    )
    expect(r.inline).toEqual(['in'])
    expect(r.inBody).toEqual(['gap', 'other', 'dirty', 'noline'])
    expect(r.payload.comments).toHaveLength(1)
    expect(r.payload.body).toContain("4 comments couldn't be placed on their lines in this PR's diff")
    expect(r.payload.body).toContain('**`a.ts:6-10`**')
    expect(r.payload.body).toContain('**`b.ts:3`**')
    // A suggestion can't apply outside a line comment, so it is a plain code block there.
    expect(r.payload.body).toContain('Suggested change:\n```\nx\n```')
    expect(r.payload.body).not.toContain('```suggestion')
    expect(r.payload).not.toHaveProperty('commit_id')
  })
  it('puts everything in the body when the worktree is not on the PR head', () => {
    const r = preparedReviewPayload([c('1', {})], { ...target, headMatches: false })
    expect(r.inline).toEqual([])
    expect(r.payload.body).toContain("One comment couldn't be placed on its lines")
  })
})

describe('suggestion blocks', () => {
  it('uses a longer fence when the code has backticks', () => {
    expect(suggestionBlock('const s = `x`\n')).toBe('```suggestion\nconst s = `x`\n```')
    expect(suggestionBlock('```js\ncode\n```')).toBe('````suggestion\n```js\ncode\n```\n````')
  })
  it('leaves comments without a suggestion as their text', () => {
    expect(preparedText({ message: ' Just text \n' })).toBe('Just text')
  })
})
