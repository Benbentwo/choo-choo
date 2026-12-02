import { describe, it, expect } from 'vitest'
import { parseFindings, findingsFromItems, splitFindingsBlock, kindOf, draftsMessage, hiddenDraftsQuestion, REVIEW_PROMPT, SECURITY_REVIEW_PROMPT } from '../src/renderer/src/review'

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
  it('sends drafts to the agent with their suggested code', () => {
    const msg = draftsMessage([
      { file: 'a.ts', line: 5, startLine: 3, severity: 'low', message: 'Use a loop', suggestion: 'loop()' },
      { file: 'b.ts', line: 7, severity: 'high', message: 'Null deref' }
    ])
    expect(msg).toContain('1. a.ts:3-5 (low): Use a loop')
    expect(msg).toContain('Suggested replacement for lines 3-5:\n```\nloop()\n```')
    expect(msg).toContain('2. b.ts:7 (high): Null deref')
  })
})

describe('hiddenDraftsQuestion', () => {
  const d = (id: string, posted?: boolean) => ({ id, file: 'a.ts', line: 1, severity: 'low' as const, message: 'm', posted })
  it('asks only when the replaced review still has unposted drafts', () => {
    expect(hiddenDraftsQuestion('code', [d('1'), d('2'), d('3', true)], undefined)).toBe('2 unposted drafts from the last review will be hidden. Start a new review?')
    expect(hiddenDraftsQuestion('claude', [d('1')], undefined)).toBe('1 unposted draft from the last review will be hidden. Start a new review?')
    expect(hiddenDraftsQuestion('code', [d('1', true)], undefined)).toBeNull()
    expect(hiddenDraftsQuestion('code', undefined, [d('1')])).toBeNull()
    expect(hiddenDraftsQuestion('security', [d('1')], [d('2')])).toMatch(/^1 unposted draft /)
  })
})
