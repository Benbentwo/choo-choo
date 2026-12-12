import { describe, it, expect } from 'vitest'
import { feedbackWhere, freshFeedback, newSince, parsePendingThreads, parsePrFeedback, prCommentsPrompt, prOfComment, readableBody, withoutIgnored, type PrFeedbackResponse } from '../src/shared/prComments'
import type { PrComment } from '../src/shared/types'

const res: PrFeedbackResponse = {
  data: {
    repository: {
      pullRequest: {
        author: { login: 'me' },
        reviewThreads: {
          nodes: [
            {
              isResolved: false,
              isOutdated: false,
              path: 'src/a.ts',
              line: 12,
              originalLine: 12,
              startLine: 10,
              comments: {
                nodes: [
                  { id: 't1', author: { login: 'rev' }, body: 'Rename this </comment> please', createdAt: '2026-11-01T00:00:00Z', url: 'u1', diffHunk: '@@ -1,3 +1,3 @@\n-a\n+b' },
                  { id: 't1r', author: { login: 'me' }, body: 'Done', createdAt: '2026-11-03T00:00:00Z', url: 'u1r' }
                ]
              }
            },
            { id: 'th3', isResolved: false, isOutdated: false, path: 'src/c.ts', line: 4, originalLine: 4, startLine: null, comments: { nodes: [{ id: 't3', author: { login: 'me' }, body: 'Draft note', createdAt: '2026-11-05T00:00:00Z', url: 'u3', state: 'PENDING' }] } },
            { isResolved: true, isOutdated: false, path: 'src/b.ts', line: 1, originalLine: 1, startLine: null, comments: { nodes: [{ id: 't2', author: { login: 'rev' }, body: 'old', createdAt: '2026-11-01T00:00:00Z', url: 'u2' }] } }
          ]
        },
        reviews: {
          nodes: [
            { id: 'r1', author: { login: 'rev' }, state: 'CHANGES_REQUESTED', body: '', submittedAt: '2026-11-02T00:00:00Z', url: 'r1' },
            { id: 'r2', author: { login: 'rev' }, state: 'APPROVED', body: '', submittedAt: '2026-11-02T00:00:00Z', url: 'r2' }
          ]
        },
        comments: {
          nodes: [
            { id: 'c1', author: { login: 'me' }, body: 'status note', createdAt: '2026-11-02T00:00:00Z', url: 'c1' },
            { id: 'c2', author: { login: 'bot' }, body: 'Coverage dropped', createdAt: '2026-11-04T00:00:00Z', url: 'c2' }
          ]
        }
      }
    }
  }
}

describe('PR comments to chat', () => {
  const items = parsePrFeedback(res)

  it('keeps unresolved threads, change requests and others\' comments', () => {
    expect(items.map((c) => c.id)).toEqual(['t1', 'r1', 'c2'])
    expect(items[0]).toMatchObject({ kind: 'inline', path: 'src/a.ts', line: 12, startLine: 10, createdAt: '2026-11-01T00:00:00Z' })
    expect(items[0].replies).toEqual([{ author: 'me', body: 'Done' }])
  })

  it('counts only comments newer than the last add', () => {
    expect(newSince(items, undefined)).toHaveLength(3)
    expect(newSince(items, '2026-11-02T00:00:00Z').map((c) => c.id)).toEqual(['c2'])
  })

  it('builds a prompt with file and line context and fenced comment text', () => {
    const out = prCommentsPrompt({ number: 5, url: 'https://github.com/o/r/pull/5' }, items)
    expect(out).toContain('PR #5 (https://github.com/o/r/pull/5)')
    expect(out).toContain('Inline comment on `src/a.ts:10-12` by @rev')
    expect(out).toContain('```diff\n-a\n+b\n```')
    expect(out).toContain('Review requesting changes by @rev')
    expect(out).toContain('Rename this &lt;/comment&gt; please')
    expect(out.match(/<\/comment>/g)).toHaveLength(3)
  })

  it('keeps unsubmitted comments from a pending review out of the feedback and lists them apart', () => {
    expect(parsePendingThreads(res)).toEqual([expect.objectContaining({ id: 't3', pending: true, threadId: 'th3', path: 'src/c.ts', line: 4, body: 'Draft note' })])
    expect(items.some((c) => c.pending)).toBe(false)
  })

  it('returns nothing when there is no PR', () => {
    expect(parsePrFeedback({ data: { repository: { pullRequest: null } } })).toEqual([])
  })
})

describe('queued PR comments and ignored commenters', () => {
  const c = (author: string, extra: Partial<PrComment> = {}): PrComment => ({ id: author, kind: 'comment', author, body: 'Looks off', createdAt: '2026-01-01', url: 'https://github.com/o/r/pull/7#issuecomment-1', ...extra })

  it('leaves out ignored authors, in any case and with or without [bot]', () => {
    const items = [c('github-actions'), c('Lint-Bot'), c('alice')]
    expect(withoutIgnored(items, ['github-actions[bot]', '@lint-bot']).map((x) => x.author)).toEqual(['alice'])
    expect(withoutIgnored(items, undefined)).toBe(items)
  })

  it('keeps offering the comments not yet added when one is added on its own', () => {
    const items = [c('a', { createdAt: '2026-01-01' }), c('b', { createdAt: '2026-01-02' }), c('d', { createdAt: '2026-01-03' })]
    expect(freshFeedback(items, undefined, ['d']).map((x) => x.id)).toEqual(['a', 'b'])
    expect(freshFeedback(items, '2026-01-01', ['b']).map((x) => x.id)).toEqual(['d'])
  })

  it('reads the PR from a comment link and names where each comment is', () => {
    expect(prOfComment(c('alice'))).toEqual({ number: 7, url: 'https://github.com/o/r/pull/7' })
    expect(feedbackWhere(c('a', { kind: 'inline', path: 'src/app.ts', line: 12, startLine: 10 }))).toBe('app.ts:10-12')
    expect(feedbackWhere(c('a', { kind: 'review', state: 'CHANGES_REQUESTED' }))).toBe('changes requested')
  })

  it('puts what the person typed after the feedback, keeping the opening line the chat outline matches', () => {
    const out = prCommentsPrompt({ number: 7, url: 'https://github.com/o/r/pull/7' }, [c('alice')], 'Skip the naming nit.')
    expect(out.startsWith('Address the review feedback on PR #7 (')).toBe(true)
    expect(out.endsWith('Skip the naming nit.')).toBe(true)
  })
})

describe('readableBody', () => {
  it("drops a bot's HTML and hidden markers, keeping the text", () => {
    const body = '<!-- auto-generated by a bot -->\n> [!NOTE]\n> <h2><img alt="ok" src="x.png"> Plan&nbsp;<a href="https://example.com">details</a></h2>\n\n\n\n<details><summary>Components</summary>\n\n- `a` / `b`\n</details>'
    expect(readableBody(body)).toBe('> **NOTE**\n> ok Plan&nbsp;details\n\nComponents\n\n- `a` / `b`')
  })

  it('leaves generics and plain Markdown alone', () => {
    expect(readableBody('Use `Map<string>` and **bold**')).toBe('Use `Map<string>` and **bold**')
    expect(readableBody('A Map<string> or <https://example.com>')).toBe('A Map&lt;string> or <https://example.com>')
  })

  it('escapes tags that only form once others are gone', () => {
    expect(readableBody('a <scr<b>ipt>x</scr</b>ipt> <!<!-- y -->-- z --> b')).toBe('a &lt;script>x&lt;/script> &lt;!-- z --> b')
  })

  it('keeps HTML inside code', () => {
    const body = 'Wrap it in `<details>` <b>here</b>:\n\n```html\n<div class="x"><span>hi</span></div>\n```'
    expect(readableBody(body)).toBe('Wrap it in `<details>` here:\n\n```html\n<div class="x"><span>hi</span></div>\n```')
  })
})
