import { describe, it, expect } from 'vitest'
import { goesInSummary, pendingThreadInputs, preparedText, reviewPayload, splitSuggestion, suggestionBlock, summaryWith, type PrDiffTarget, type ReviewDraft } from '../src/shared/prReview'

const target: PrDiffTarget = { lines: { 'a.ts': { new: [3, 4, 5, 6, 10], old: [] }, 'dirty.ts': { new: [1], old: [] } }, headMatches: true, dirty: ['dirty.ts'], head: 'abc' }
const d = (over: Partial<ReviewDraft>): ReviewDraft => ({ file: 'a.ts', start: 3, end: 3, side: 'new', text: 'Fix it', ...over })

describe('AI drafts in the GitHub review', () => {
  it('posts suggestions and ranges inline as one review', () => {
    const p = reviewPayload([d({ start: 3, end: 5, text: preparedText({ message: 'Fix it', suggestion: 'a()\nb()' }) })], 'Looks good', 'APPROVE', 'abc')
    expect(p).toEqual({
      commit_id: 'abc',
      event: 'APPROVE',
      body: 'Looks good',
      comments: [{ path: 'a.ts', body: 'Fix it\n\n```suggestion\na()\nb()\n```', line: 5, side: 'RIGHT', start_line: 3, start_side: 'RIGHT' }]
    })
  })
  it('sends only comments GitHub would refuse on their lines to the summary', () => {
    expect(goesInSummary(d({}), target)).toBe(false)
    expect(goesInSummary(d({ start: 6, end: 10 }), target)).toBe(true)
    expect(goesInSummary(d({ file: 'b.ts' }), target)).toBe(true)
    expect(goesInSummary(d({ start: 0, end: 0 }), target)).toBe(true)
    // These block the submit instead: the line numbers can't be trusted.
    expect(goesInSummary(d({ file: 'dirty.ts', start: 2, end: 2 }), target)).toBe(false)
    expect(goesInSummary(d({ start: 7, end: 7, stale: true }), target)).toBe(false)
    expect(goesInSummary(d({ start: 7, end: 7 }), { ...target, headMatches: false })).toBe(false)
    expect(goesInSummary(d({}), null)).toBe(false)
  })
  it('adds the outside comments under the summary, suggestions as plain code', () => {
    const body = summaryWith('My summary', [d({ start: 6, end: 10, text: preparedText({ message: 'Range', suggestion: 'x' }) }), d({ file: 'b.ts', start: 0, end: 0, text: 'Whole file' })])
    expect(body).toBe("My summary\n\n2 comments couldn't be placed on their lines in this PR's diff:\n\n**`a.ts:6-10`**\n\nRange\n\nSuggested change:\n```\nx\n```\n\n**`b.ts`**\n\nWhole file")
    expect(summaryWith(' only ', [])).toBe('only')
    expect(summaryWith('', [d({ start: 7, end: 7 })])).toMatch(/^One comment couldn't be placed/)
  })
})

describe('pendingThreadInputs', () => {
  it('adds drafts to a review started on github.com, ranges and removed lines included', () => {
    expect(pendingThreadInputs([d({ start: 3, end: 5 }), d({ start: 4, end: 4, side: 'old', text: 'Gone' })], 'PRR_1')).toEqual([
      { pullRequestReviewId: 'PRR_1', path: 'a.ts', body: 'Fix it', line: 5, side: 'RIGHT', startLine: 3, startSide: 'RIGHT' },
      { pullRequestReviewId: 'PRR_1', path: 'a.ts', body: 'Gone', line: 4, side: 'LEFT' }
    ])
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
  it('splits a draft back into its message and suggestion', () => {
    expect(splitSuggestion(preparedText({ message: 'Fix it', suggestion: 'a()\nb()' }))).toEqual({ message: 'Fix it', suggestion: 'a()\nb()' })
    expect(splitSuggestion(preparedText({ message: 'Ticks', suggestion: '```js\nx\n```' }))).toEqual({ message: 'Ticks', suggestion: '```js\nx\n```' })
    expect(splitSuggestion('No suggestion here')).toEqual({ message: 'No suggestion here' })
    expect(splitSuggestion('Code but not a suggestion\n\n```ts\nx\n```')).toEqual({ message: 'Code but not a suggestion\n\n```ts\nx\n```' })
  })
})
