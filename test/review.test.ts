import { describe, it, expect } from 'vitest'
import { parseFindings, findingsFromItems, splitFindingsBlock, kindOf, withReviewDrafts, findingDraft, reportedFindings, REVIEW_PROMPT, SECURITY_REVIEW_PROMPT } from '../src/renderer/src/review'
import { useStore, gist, editCodeComment, commentCounts, reviewOrder } from '../src/renderer/src/store'

describe('review findings', () => {
  it('parses the last json block and normalizes fields', () => {
    const text = 'Summary.\n```json\n[{"file":"x"}]\n```\nMore\n```json\n[{"file":"./src/a.ts","line":12,"severity":"high","message":"Null deref","fix":"Guard it"},{"file":"b.ts","severity":"weird","message":"m","line":0},{"nope":1}]\n```'
    expect(parseFindings(text)).toEqual([
      { file: 'src/a.ts', line: 12, severity: 'high', message: 'Null deref', fix: 'Guard it' },
      { file: 'b.ts', line: undefined, severity: 'medium', message: 'm', fix: undefined }
    ])
  })
  it('accepts an object with findings and returns null without a block', () => {
    expect(parseFindings('```json\n{"findings":[]}\n```')).toEqual([])
    expect(parseFindings('no json here')).toBeNull()
    expect(parseFindings('```json\nnot json\n```')).toBeNull()
  })
  it('only reads findings from the latest turn', () => {
    const a = { id: '1', kind: 'assistant' as const, text: '```json\n[]\n```', ts: 1 }
    const u = { id: '2', kind: 'user' as const, text: 'again', ts: 2 }
    expect(findingsFromItems([a])).toEqual([])
    expect(findingsFromItems([a, u])).toBeNull()
  })
  it('skips draft discussions, so talking a draft over keeps the review findings', () => {
    const a = { id: '1', kind: 'assistant' as const, text: '```json\n[{"file":"a.ts","line":1,"message":"m"}]\n```', ts: 1 }
    const u = { id: '2', kind: 'user' as const, text: '[Draft comment discussion: d1]\nWhy?', ts: 2 }
    const r = { id: '3', kind: 'assistant' as const, text: 'Because.', ts: 3 }
    expect(findingsFromItems([a, u, r])).toHaveLength(1)
  })
})


describe('review prompts', () => {
  it('adds the reviewer rules only in strict mode and keeps the JSON format', () => {
    expect(REVIEW_PROMPT('main')).not.toContain('Cross-boundary')
    expect(REVIEW_PROMPT('main', true)).toContain('Cross-boundary')
    expect(SECURITY_REVIEW_PROMPT('main')).toContain('```json')
  })
})

describe('splitFindingsBlock', () => {
  it('cuts a reply around its findings block', () => {
    const r = splitFindingsBlock('I found 1 issue.\n\n```json\n[{"file":"a.ts","line":3,"severity":"low","message":"m"}]\n```\nDone.')
    expect(r).toEqual({ before: 'I found 1 issue.', findings: [{ file: 'a.ts', line: 3, severity: 'low', message: 'm', fix: undefined }], after: 'Done.' })
  })
  it('keeps an empty findings list, and leaves other JSON and plain replies alone', () => {
    expect(splitFindingsBlock('Clean.\n```json\n[]\n```')).toEqual({ before: 'Clean.', findings: [], after: '' })
    expect(splitFindingsBlock('Config:\n```json\n{"name":"x"}\n```')).toBeNull()
    expect(splitFindingsBlock('Rows:\n```json\n[{"id":1},{"id":2}]\n```')).toBeNull()
    expect(splitFindingsBlock('no block')).toBeNull()
  })
})

describe('draft review comments', () => {
  it('parses suggestions, ranges and the body alias, and keeps fix working', () => {
    const text = '```json\n' + JSON.stringify([
      { file: 'a.ts', startLine: 3, line: 5, severity: 'low', message: 'Use a loop', suggestion: 'for (const x of xs) use(x)\n' },
      { file: 'b.ts', line: 7, severity: 'high', body: 'Null deref', fix: 'Guard it' },
      { file: 'c.ts', startLine: 9, line: 4, severity: 'low', message: 'bad range', suggestion: '  ' },
      { file: 'd.ts', start_line: 1, line: 2, severity: 'low', message: 'snake case' }
    ]) + '\n```'
    expect(parseFindings(text)).toEqual([
      { file: 'a.ts', line: 5, startLine: 3, severity: 'low', message: 'Use a loop', suggestion: 'for (const x of xs) use(x)' },
      { file: 'b.ts', line: 7, severity: 'high', message: 'Null deref', fix: 'Guard it' },
      { file: 'c.ts', line: 4, severity: 'low', message: 'bad range' },
      { file: 'd.ts', line: 2, startLine: 1, severity: 'low', message: 'snake case' }
    ])
  })
  it('asks for comments with suggestions and forbids posting or editing', () => {
    for (const p of [REVIEW_PROMPT('main'), SECURITY_REVIEW_PROMPT('main')]) {
      expect(p).toContain('"suggestion"')
      expect(p).toContain('"startLine"')
      expect(p).toMatch(/Do not post anything to GitHub/)
      expect(p).toMatch(/do not change any files/)
    }
    // The chat shows these as button names by their first line.
    expect(REVIEW_PROMPT('main')).toMatch(/^Review the changes on this branch compared to `/)
    expect(SECURITY_REVIEW_PROMPT('main')).toMatch(/^Do a security review of the changes on this branch compared to `/)
  })
  it('tells the two kinds of review apart, including old /code-review chats', () => {
    expect(kindOf({ reviewKind: 'claude', title: 'x' })).toBe('claude')
    expect(kindOf({ title: 'Claude Code review' })).toBe('claude')
    expect(kindOf({ reviewKind: 'code', title: 'Claude Code review' })).toBe('claude')
    expect(kindOf({ title: 'Review' })).toBe('code')
    expect(kindOf({ reviewKind: 'security', title: 'Security review' })).toBe('security')
  })
  it('drafts findings into the GitHub review, with suggestions as ```suggestion blocks', () => {
    const d = findingDraft({ file: 'a.ts', startLine: 3, line: 5, severity: 'low', message: 'Use a loop', suggestion: 'loop()' }, { reviewChat: 'r1', reviewSource: 'code' })
    expect(d).toMatchObject({ file: 'a.ts', start: 3, end: 5, side: 'new', dest: 'github', fromFinding: true, severity: 'low', reviewChat: 'r1', text: 'Use a loop\n\n```suggestion\nloop()\n```' })
    expect(findingDraft({ file: 'b.ts', severity: 'high', message: 'Whole file' })).toMatchObject({ start: 0, end: 0 })
  })
  it('keeps a tl;dr for the list, apart from the text that gets posted', () => {
    const text = '```json\n[{"file":"a.ts","line":2,"severity":"low","tldr":" Loop never ends ","message":"The loop never ends because i is not incremented."}]\n```'
    const [f] = parseFindings(text)!
    expect(f.tldr).toBe('Loop never ends')
    const d = findingDraft(f)
    expect(d).toMatchObject({ tldr: 'Loop never ends', text: 'The loop never ends because i is not incremented.', aiText: 'The loop never ends because i is not incremented.' })
    expect(parseFindings('```json\n[{"file":"a.ts","message":"x"}]\n```')![0].tldr).toBeUndefined()
    expect(reportedFindings({ findings: [{ file: 'a.ts', line: 1, summary: 'Long summary', short_summary: 'Short one', failure_scenario: '' }] })![0].tldr).toBe('Short one')
    for (const p of [REVIEW_PROMPT('main'), SECURITY_REVIEW_PROMPT('main')]) expect(p).toContain('"tldr"')
  })
})

describe('draft gist, edits and counts', () => {
  it('falls back to the first sentence, without the suggested change', () => {
    expect(gist({ tldr: 'Short', text: 'Long. More.' })).toBe('Short')
    expect(gist({ text: 'Off by one here. The loop skips the last item.\n\n```suggestion\nfor (;;)\n```' })).toBe('Off by one here.')
    expect(gist({ text: 'No full stop at all' })).toBe('No full stop at all')
  })
  it('drops the tl;dr and marks an AI draft edited only when the text changes', () => {
    const c = { id: 'c', file: 'a.ts', start: 1, end: 1, side: 'new' as const, code: '', text: 'old', tldr: 'gist', reviewChat: 'r', dest: 'github' as const }
    useStore.getState().set({ codeComments: { w: [c] } })
    editCodeComment('w', 'c', 'old')
    expect(useStore.getState().codeComments.w[0]).toMatchObject({ tldr: 'gist' })
    expect(useStore.getState().codeComments.w[0].edited).toBeUndefined()
    editCodeComment('w', 'c', 'new')
    expect(useStore.getState().codeComments.w[0]).toMatchObject({ text: 'new', edited: true })
    expect(useStore.getState().codeComments.w[0].tldr).toBeUndefined()
  })
  it('orders review drafts by file, then line, leaving agent comments out', () => {
    const c = (id: string, file: string, start: number, dest: 'github' | 'agent' = 'github') => ({ id, file, start, end: start, side: 'new' as const, code: '', text: '', dest })
    expect(reviewOrder([c('1', 'b.ts', 1), c('2', 'a.ts', 9), c('3', 'a.ts', 2), c('4', 'a.ts', 1, 'agent')]).map((x) => x.id)).toEqual(['3', '2', '1'])
  })
  it('counts drafts and open line threads per file', () => {
    const m = commentCounts([{ file: 'a.ts' }, { file: 'a.ts' }, { file: 'b.ts' }], [{ kind: 'inline', path: 'b.ts' }, { kind: 'comment' }, { kind: 'inline', path: 'c.ts' }])
    expect(Object.fromEntries(m)).toEqual({ 'a.ts': 2, 'b.ts': 2, 'c.ts': 1 })
  })
})

describe('withReviewDrafts', () => {
  const f = (message: string) => ({ file: 'a.ts', line: 1, severity: 'low' as const, message })
  const mine = { id: 'm', file: 'a.ts', start: 1, end: 1, side: 'new' as const, code: '', text: 'by hand', dest: 'github' as const }
  it('replaces unedited drafts from an earlier run of the same kind and keeps the rest', () => {
    let list = withReviewDrafts([mine], 'r1', 'code', [f('one'), f('two')], 'abc')
    expect(list.map((c) => c.text)).toEqual(['by hand', 'one', 'two'])
    expect(list[1]).toMatchObject({ commit: 'abc', reviewChat: 'r1', reviewSource: 'code' })
    list = list.map((c) => (c.text === 'two' ? { ...c, text: 'two, edited', edited: true } : c))
    list = withReviewDrafts(list, 's1', 'security', [f('sec')])
    list = withReviewDrafts(list, 'r2', 'code', [f('three')])
    expect(list.map((c) => c.text)).toEqual(['by hand', 'two, edited', 'sec', 'three'])
  })
  it('drafts a review chat only once', () => {
    const once = withReviewDrafts([], 'r1', 'code', [f('one')])
    expect(withReviewDrafts(once, 'r1', 'code', [f('one')])).toEqual(once)
  })
})
