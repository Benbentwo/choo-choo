import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LESSONS_HEADING, MAX_LESSONS, draftChanges, lessonsIn, lessonsPrompt, memoryForReview, parseLessons, withLessons } from '../src/shared/reviewLessons'

const home = mkdtempSync(join(tmpdir(), 'choo-revmem-'))
vi.mock('electron', () => ({ app: { getPath: () => home } }))
vi.mock('node:os', async (orig) => ({ ...(await orig<typeof import('node:os')>()), homedir: () => home }))
const orch = await import('../src/main/orchestrator')
const { reviewMemory, reviewScope, learnFromReview } = await import('../src/main/reviewMemory')
const { REVIEW_PROMPT, SECURITY_REVIEW_PROMPT, findingDraft } = await import('../src/renderer/src/review')

const repos = [
  { id: 'r1', name: 'web', path: '/x/web', defaultBranch: 'main' },
  { id: 'r2', name: 'api', path: '/x/api', defaultBranch: 'main' }
]
const groups = [{ id: 'g1', name: 'Launch v2', repoIds: ['r1', 'r2'], createdAt: 1 }]
const ws = (extra: object = {}) => ({ id: 'w1', repoId: 'r1', name: 'oslo', branch: 'b', baseRef: 'main', path: '/w', title: 'T', createdAt: 1, ...extra })

describe('review lessons in a memory file', () => {
  it('adds a dated section at the end, leaving the rest alone', () => {
    const out = withLessons('# Launch v2\n\n- Ship behind a flag\n', ['Do not flag import order.'], '2026-12-02')
    expect(out).toBe(`# Launch v2\n\n- Ship behind a flag\n\n${LESSONS_HEADING}\nWhat the person changed in AI-drafted review comments. AI reviews follow these.\n\n- Do not flag import order. (2026-12-02)\n`)
    expect(lessonsIn(out)).toEqual(['Do not flag import order. (2026-12-02)'])
  })
  it('appends to an existing section in the middle and skips lessons it already has', () => {
    const mem = `# P\n\n${LESSONS_HEADING}\n\n- Keep comments short. (2026-11-01)\n\n## Decisions\n- Use Postgres\n`
    const out = withLessons(mem, ['keep comments short', 'Ask before suggesting renames.'], '2026-12-02')
    expect(lessonsIn(out)).toEqual(['Keep comments short. (2026-11-01)', 'Ask before suggesting renames. (2026-12-02)'])
    expect(out).toContain('## Decisions\n- Use Postgres')
    expect(withLessons(mem, ['Keep comments short.'], '2026-12-02')).toBe(mem)
  })
  it('keeps only the newest lessons', () => {
    let mem = ''
    for (let i = 0; i < MAX_LESSONS + 5; i++) mem = withLessons(mem, [`Lesson number ${i}.`], '2026-12-02')
    const list = lessonsIn(mem)
    expect(list).toHaveLength(MAX_LESSONS)
    expect(list[0]).toContain('Lesson number 5.')
    expect(mem.startsWith(LESSONS_HEADING)).toBe(true)
  })
  it('parses the model reply defensively', () => {
    expect(parseLessons({ lessons: ['a', ' ', 3, 'b', 'c', 'd'] })).toEqual(['a', 'b', 'c'])
    expect(parseLessons(null)).toEqual([])
    expect(parseLessons({ lessons: 'nope' })).toEqual([])
  })
})

describe('what the person changed in AI drafts', () => {
  it('finds edited and deleted AI drafts, ignoring whitespace-only edits and hand-written drafts', () => {
    const r = draftChanges(
      [
        { file: 'a.ts', start: 3, end: 3, text: 'Nit: rename it', aiText: 'Rename this variable, it is unclear.' },
        { file: 'a.ts', start: 7, end: 8, text: 'Same  text', aiText: 'Same text' },
        { file: 'b.ts', start: 1, end: 1, text: 'mine' }
      ],
      [{ file: 'c.ts', start: 0, end: 0, text: 'Add a test.' }]
    )
    expect(r.kept).toBe(1)
    expect(r.changes).toEqual([
      { kind: 'edited', where: 'a.ts:3', before: 'Rename this variable, it is unclear.', after: 'Nit: rename it' },
      { kind: 'deleted', where: 'c.ts', before: 'Add a test.' }
    ])
  })
  it('remembers what the AI first wrote on each draft', () => {
    const d = findingDraft({ file: 'a.ts', line: 2, severity: 'low', message: 'Hi', suggestion: 'x' })
    expect(d.aiText).toBe(d.text)
  })
  it('asks for a few general lessons and lists the known ones', () => {
    const p = lessonsPrompt([{ kind: 'deleted', where: 'a.ts:1', before: 'Add a docstring.' }], 2, ['Keep it short.'])
    expect(p).toContain('DELETED at a.ts:1')
    expect(p).toContain('2 other AI comments were posted unchanged.')
    expect(p).toContain('- Keep it short.')
    expect(p).toContain('{"lessons": []}')
  })
})

describe('the memory a review reads', () => {
  it("uses the project's memory when the workspace is in one, else the repo's", () => {
    expect(reviewScope(ws({ orchestratorId: 'g1' }) as never, { repos, groups })?.kind).toBe('project')
    expect(reviewScope(ws({ orchestratorId: 'r1' }) as never, { repos, groups })?.kind).toBe('repo')
    expect(reviewScope(ws() as never, { repos, groups })?.scope.name).toBe('web')
    expect(reviewScope(ws({ repoId: 'gone' }) as never, { repos, groups })).toBeNull()
  })
  it('reads the file and counts its lessons', () => {
    const scope = orch.groupScope(groups[0], repos)
    orch.writeMemory(scope, withLessons('# Launch v2\n', ['Prefer early returns.'], '2026-12-01'))
    const m = reviewMemory(ws({ orchestratorId: 'g1' }) as never, { repos, groups })!
    expect(m).toMatchObject({ kind: 'project', name: 'Launch v2', groupId: 'g1', lessons: 1, path: orch.memoryPath(scope) })
  })
  it('goes in the review prompts after the draft-only rule, and not at all when empty', () => {
    const block = memoryForReview({ kind: 'project', name: 'Launch v2', path: '/m.md', text: '- Prefer early returns.' })
    expect(block).toContain('part of the project "Launch v2"')
    expect(block).toContain('<project-memory path="/m.md">\n- Prefer early returns.\n</project-memory>')
    expect(memoryForReview({ kind: 'repo', name: 'web', path: '/m.md', text: '  ' })).toBe('')
    expect(memoryForReview(null)).toBe('')
    const p = REVIEW_PROMPT('main', false, block)
    expect(p.startsWith('Review the changes on this branch')).toBe(true)
    expect(p.indexOf('Do not post anything')).toBeLessThan(p.indexOf('<project-memory'))
    expect(SECURITY_REVIEW_PROMPT('main', block)).toContain('<project-memory')
    expect(REVIEW_PROMPT('main')).not.toContain('<project-memory')
  })
})

describe('learning from a submitted review', () => {
  const w = ws({ orchestratorId: 'g1' }) as never
  it('saves the lessons the model writes, redacting secrets in what it sends', async () => {
    let sent = ''
    const r = await learnFromReview(w, { repos, groups }, [{ kind: 'edited', where: 'a.ts:1', before: 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789 leaks', after: 'Nit' }], 0, async (p) => {
      sent = p
      return { lessons: ['Mark style comments as Nit.'] }
    })
    expect(sent).not.toContain('ghp_abcdefghijklmnopqrstuvwxyz0123456789')
    expect(r.lessons).toEqual(['Mark style comments as Nit.'])
    expect(r.memory?.lessons).toBe(2)
    expect(orch.readMemory(orch.groupScope(groups[0], repos))).toContain('- Mark style comments as Nit. (')
  })
  it("doesn't call the model with no changes, and leaves the file alone when nothing general came back", async () => {
    const before = orch.readMemory(orch.groupScope(groups[0], repos))
    const ask = vi.fn(async () => ({ lessons: [] }))
    expect((await learnFromReview(w, { repos, groups }, [], 3, ask)).lessons).toEqual([])
    expect(ask).not.toHaveBeenCalled()
    await learnFromReview(w, { repos, groups }, [{ kind: 'deleted', where: 'a.ts', before: 'x' }], 0, ask)
    expect(orch.readMemory(orch.groupScope(groups[0], repos))).toBe(before)
  })
})
