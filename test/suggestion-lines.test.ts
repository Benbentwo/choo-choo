import { describe, it, expect } from 'vitest'
import { hunkTail, replacedLines } from '../src/shared/prReview'

describe('replacedLines', () => {
  it('keeps the new-side rows of a draft, without their markers', () => {
    expect(replacedLines('  keep\n- gone\n+ added')).toEqual(['keep', 'added'])
    expect(replacedLines(undefined)).toEqual([])
  })
})

describe('hunkTail', () => {
  const hunk = '@@ -1,4 +1,4 @@\n a\n-b\n+c\n d'
  it('takes the last new-side rows of a thread diff hunk', () => {
    expect(hunkTail(hunk, 2)).toEqual(['c', 'd'])
    expect(hunkTail(hunk, 1)).toEqual(['d'])
  })
  it('is empty without a hunk', () => {
    expect(hunkTail(undefined, 1)).toEqual([])
    expect(hunkTail(hunk, 0)).toEqual([])
  })
})
