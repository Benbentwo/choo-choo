/**
 * Review memory (docs/prd/review-memory.md): AI reviews read the memory of the project the PR is open
 * in, and what the person changes in AI-drafted comments comes back to that memory as review lessons.
 * Pure helpers; src/main/reviewMemory.ts reads and writes the files, the renderer collects the edits.
 */

/** The heading Choo Choo keeps review lessons under in a memory file. Everything else in the file is left as it is. */
export const LESSONS_HEADING = '## Review lessons'
/** Lessons kept; the oldest go first. */
export const MAX_LESSONS = 30

/** What the person did to one AI-drafted comment before submitting the review. */
export type DraftChange =
  | { kind: 'edited'; where: string; before: string; after: string; /** What the person told the agent while talking the draft over. */ said?: string[] }
  | { kind: 'deleted'; where: string; before: string }

/** Which memory a review used: the project the workspace is in, else the repo's own orchestrator memory. */
export interface ReviewMemory {
  kind: 'project' | 'repo'
  /** The project's or repo's name. */
  name: string
  /** The project (group) id, for a project. */
  groupId?: string
  path: string
  text: string
  /** How many bullets are under the Review lessons heading. */
  lessons: number
}

/** The lines of the Review lessons section: where it starts and ends in the file, and its bullets. */
function section(lines: string[]): { start: number; end: number; bullets: string[] } | null {
  const start = lines.findIndex((l) => l.trim().toLowerCase() === LESSONS_HEADING.toLowerCase())
  if (start < 0) return null
  let end = start + 1
  while (end < lines.length && !/^#{1,2}\s/.test(lines[end])) end++
  return { start, end, bullets: lines.slice(start + 1, end).filter((l) => /^\s*[-*]\s+\S/.test(l)) }
}

/** The bullets under Review lessons, without their markers. */
export function lessonsIn(memory: string): string[] {
  return section(memory.split('\n'))?.bullets.map((b) => b.replace(/^\s*[-*]\s+/, '').trim()) ?? []
}

const norm = (s: string) => s.toLowerCase().replace(/\s*\(\d{4}-\d{2}-\d{2}\)\s*$/, '').replace(/[^\w]+/g, ' ').trim()

/**
 * The memory file with new lessons added under Review lessons (made at the end when missing), each
 * dated, skipping ones already there. Keeps the newest MAX_LESSONS. The rest of the file is unchanged.
 */
export function withLessons(memory: string, lessons: string[], date: string): string {
  const lines = memory.replace(/\s+$/, '').split('\n')
  const found = section(lines)
  const old = found?.bullets.map((b) => b.trimEnd()) ?? []
  const seen = new Set(old.map((b) => norm(b.replace(/^\s*[-*]\s+/, ''))))
  const fresh = lessons
    .map((l) => l.replace(/\s+/g, ' ').replace(/^[-*]\s+/, '').trim())
    .filter((l) => l && !seen.has(norm(l)) && (seen.add(norm(l)), true))
    .map((l) => `- ${l} (${date})`)
  if (!fresh.length) return memory
  const bullets = [...old, ...fresh].slice(-MAX_LESSONS)
  const block = [LESSONS_HEADING, 'What the person changed in AI-drafted review comments. AI reviews follow these.', '', ...bullets]
  if (!found) return [...(memory.trim() ? [...lines, ''] : []), ...block, ''].join('\n')
  const after = lines.slice(found.end)
  return [...lines.slice(0, found.start), ...block, ...(after.length ? ['', ...after] : []), ''].join('\n').replace(/\n{3,}/g, '\n\n')
}

/** The part of a review prompt that hands the reviewer its memory. Empty when there is nothing in it. */
export function memoryForReview(m: Pick<ReviewMemory, 'kind' | 'name' | 'path' | 'text'> | null | undefined): string {
  const text = m?.text.trim()
  if (!m || !text) return ''
  const what = m.kind === 'project' ? `the project "${m.name}"` : `the repo ${m.name}`
  return [
    `This review is part of ${what}. Its memory holds the team's conventions, decisions and lessons from earlier reviews (under "${LESSONS_HEADING.replace(/^#+\s*/, '')}", from what the person changed in AI-drafted comments).`,
    'Follow it: leave out comments it says the person does not want, match the tone it asks for, and check what it says to check. Do not edit the memory file.',
    `<project-memory path="${m.path}">`,
    text.length > 20_000 ? `${text.slice(0, 20_000)}\n… (cut)` : text,
    '</project-memory>'
  ].join('\n')
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)

/**
 * The one-shot prompt that turns the person's changes into lessons. The reply is JSON
 * `{"lessons": ["..."]}`, empty when the changes don't say anything general.
 */
export function lessonsPrompt(changes: DraftChange[], kept: number, existing: string[]): string {
  const list = changes.slice(0, 20).map((c, i) =>
    c.kind === 'edited'
      ? `${i + 1}. EDITED at ${c.where}\nAI draft:\n${clip(c.before, 1200)}${c.said?.length ? `\nWhat the reviewer told the AI about it:\n${c.said.map((t) => `- ${clip(t, 400)}`).join('\n')}` : ''}\nPosted as:\n${clip(c.after, 1200)}`
      : `${i + 1}. DELETED at ${c.where} (not posted)\nAI draft:\n${clip(c.before, 1200)}`
  )
  return [
    'Below are review comments an AI drafted on a pull request, and what the human reviewer changed before posting the review.',
    `${kept} other AI comment${kept === 1 ? ' was' : 's were'} posted unchanged.`,
    'Write at most 3 short, general lessons for the AI reviewer to follow on future reviews of this codebase: what to stop flagging, what to word differently, what to check. Each one sentence, imperative, under 25 words, no file names or line numbers unless the lesson is about that file.',
    'Skip a change that only fixes a typo or says nothing general. Do not repeat a lesson already known.',
    'Reply with only JSON like {"lessons": ["Do not flag missing semicolons; the formatter handles them."]}, or {"lessons": []}.',
    '',
    ...(existing.length ? ['Lessons already known:', ...existing.map((l) => `- ${l}`), ''] : []),
    '<changes>',
    list.join('\n\n'),
    '</changes>'
  ].join('\n')
}

/** Lessons out of the model's reply. */
export function parseLessons(json: unknown): string[] {
  const list = (json as { lessons?: unknown })?.lessons
  return Array.isArray(list) ? list.filter((l): l is string => typeof l === 'string' && !!l.trim()).map((l) => l.trim().slice(0, 300)).slice(0, 3) : []
}

type Draft = { file: string; start: number; end: number; text: string; aiText?: string; discussion?: { who: 'you' | 'agent'; text: string }[] }

const whereOf = (d: Pick<Draft, 'file' | 'start' | 'end'>) => (d.end > 0 ? `${d.file}:${d.start === d.end ? d.start : `${d.start}-${d.end}`}` : d.file)
const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/**
 * What the person changed in AI drafts, from the drafts being submitted and the AI drafts they deleted:
 * edited ones (text differs from what the AI wrote, beyond whitespace) and deleted ones, plus how many
 * AI drafts go out unchanged. Hand-written drafts don't count.
 */
export function draftChanges(submitted: Draft[], dropped: Pick<Draft, 'file' | 'start' | 'end' | 'text'>[]): { changes: DraftChange[]; kept: number } {
  const ai = submitted.filter((d) => d.aiText !== undefined)
  const edited = ai.filter((d) => !same(d.aiText!, d.text))
  return {
    changes: [
      ...edited.map((d): DraftChange => {
        const said = (d.discussion ?? []).filter((t) => t.who === 'you').map((t) => t.text)
        return { kind: 'edited', where: whereOf(d), before: d.aiText!, after: d.text, ...(said.length ? { said } : {}) }
      }),
      ...dropped.map((d): DraftChange => ({ kind: 'deleted', where: whereOf(d), before: d.text }))
    ],
    kept: ai.length - edited.length
  }
}
