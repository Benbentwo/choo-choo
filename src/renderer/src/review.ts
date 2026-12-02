import { useEffect, useMemo } from 'react'
import type { Chat, ChatItem, ReviewFinding } from '@shared/types'
import { findingWhere, suggestionBlock, type PreparedComment } from '@shared/prReview'
import { REVIEW_CRITERIA, SECURITY_RULES } from '@shared/agentRules'
import { setPrepared, useStore } from './store'

const SEVERITIES = new Set(['high', 'medium', 'low'])

const lineNo = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : undefined)

/**
 * Pulls findings out of the last ```json block in a review reply. Choo Choo's review writes each as a
 * ready-to-post comment (`message`, or `body`), with an optional `startLine` for a range and a
 * `suggestion` with the replacement code; older replies have `fix` instead.
 */
export function parseFindings(text: string): ReviewFinding[] | null {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)]
  const raw = blocks.length ? blocks[blocks.length - 1][1] : null
  if (!raw) return null
  try {
    const data = JSON.parse(raw)
    const list = Array.isArray(data) ? data : Array.isArray(data?.findings) ? data.findings : Array.isArray(data?.comments) ? data.comments : null
    if (!list) return null
    return list
      .filter((f: any) => f && typeof f.file === 'string' && (typeof f.message === 'string' || typeof f.body === 'string'))
      .map((f: any): ReviewFinding => {
        const line = lineNo(f.line)
        const start = lineNo(f.startLine ?? f.start_line)
        const suggestion = typeof f.suggestion === 'string' && f.suggestion.trim() ? f.suggestion.replace(/\n+$/, '') : undefined
        return {
          file: f.file.replace(/^\.?\//, ''),
          line,
          ...(line && start && start < line ? { startLine: start } : {}),
          severity: SEVERITIES.has(f.severity) ? f.severity : 'medium',
          message: typeof f.message === 'string' ? f.message : f.body,
          fix: typeof f.fix === 'string' ? f.fix : undefined,
          ...(suggestion !== undefined ? { suggestion } : {})
        }
      })
  } catch {
    return null
  }
}

/**
 * A review reply cut around its findings block, so the chat can show the findings as tiles instead
 * of raw JSON. Null when the reply has no findings block (other ```json blocks stay as code).
 */
export function splitFindingsBlock(text: string): { before: string; findings: ReviewFinding[]; after: string } | null {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)]
  const last = blocks[blocks.length - 1]
  if (!last || last.index === undefined) return null
  const findings = parseFindings(text)
  // A JSON block that isn't shaped like findings is someone's data, not a review.
  if (!findings || (findings.length === 0 && !/^\s*(\[\s*\]|\{\s*"findings"\s*:\s*\[\s*\]\s*\})\s*$/.test(last[1]))) return null
  return { before: text.slice(0, last.index).trimEnd(), findings, after: text.slice(last.index + last[0].length).trimStart() }
}

export function findingsFromItems(items: ChatItem[]): ReviewFinding[] | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind === 'user') return null // the latest turn had no findings yet
    if (it.kind === 'assistant') {
      const f = parseFindings(it.text)
      if (f) return f
    }
    if (it.kind === 'tool' && it.name === 'ReportFindings') {
      const f = reportedFindings(it.input)
      if (f) return f
    }
  }
  return null
}

/** Findings from Claude Code's own /code-review, which reports them with the ReportFindings tool. */
export function reportedFindings(input: unknown): ReviewFinding[] | null {
  const list = (input as { findings?: unknown })?.findings
  if (!Array.isArray(list)) return null
  return list
    .filter((f: any) => f && typeof f.file === 'string' && typeof f.summary === 'string')
    .map((f: any) => ({
      file: f.file.replace(/^\.?\//, ''),
      line: Number.isInteger(f.line) && f.line > 0 ? f.line : undefined,
      severity: f.verdict === 'CONFIRMED' ? 'high' : f.verdict === 'PLAUSIBLE' ? 'medium' : f.category === 'correctness' ? 'medium' : 'low',
      message: typeof f.failure_scenario === 'string' && f.failure_scenario ? `${f.summary} ${f.failure_scenario}` : f.summary
    }))
}

/** Runs Claude Code's built-in /code-review skill. */
export const CLAUDE_CODE_REVIEW_PROMPT = '/code-review'

const COMMENTS_FORMAT = [
  'Summarize briefly, then end your reply with every comment in a single ```json block: an array of',
  '{"file": "path/from/repo/root", "startLine": <first line, only for a range>, "line": <last line>, "severity": "high" | "medium" | "low", "message": "the comment", "suggestion": "replacement code"}.',
  '- Line numbers are in the new version of the file, on lines this branch added or changed where you can.',
  '- Write "message" as the review comment to the PR\'s author: what is wrong and why, in a sentence or two, plain and specific.',
  '- Whenever a concrete code change fixes it, set "suggestion" to the exact code that replaces lines startLine through line (or just line), with the file\'s indentation, ready to post as a GitHub suggested change. Leave "suggestion" out when no exact change applies, when the fix spans other places, or when the code would contain three backticks in a row.',
  'Use [] when there is nothing to comment on.'
]

/** The person reads, edits and posts these comments themselves; the agent only drafts them. */
const DRAFT_ONLY =
  'You are drafting review comments for me to check, edit and post on the pull request myself. Do not post anything to GitHub (no `gh pr review`, `gh pr comment` or `gh api` calls that write) and do not change any files.'

const diffScope = (base: string) =>
  `the changes on this branch compared to \`${base}\` (use \`git diff $(git merge-base HEAD ${base})\` plus uncommitted and untracked files)`

/**
 * The Review tab's "Draft review comments" prompt: findings come back as ready-to-post PR comments with
 * suggested changes. With the reviewer agent on, it adds the reviewer's stricter rules.
 */
export const REVIEW_PROMPT = (base: string, strict = false) =>
  [
    `Review ${diffScope(base)}.`,
    DRAFT_ONLY,
    'Look for bugs, missed edge cases, security problems, and code that does not match the conventions of this repo.',
    ...(strict ? ['', REVIEW_CRITERIA, ''] : []),
    ...COMMENTS_FORMAT
  ].join('\n')

export const SECURITY_REVIEW_PROMPT = (base: string) =>
  [
    `Do a security review of ${diffScope(base)}, plus any code those changes reach.`,
    DRAFT_ONLY,
    SECURITY_RULES,
    'Map critical and high severity to "high", medium to "medium", and low or informational to "low". Start each message with the CWE id when one fits.',
    ...COMMENTS_FORMAT
  ].join('\n')

/** Which review made a list: Choo Choo's draft comments, its security review, or Claude Code's /code-review. */
export type ReviewSource = 'code' | 'security' | 'claude'

/** How each kind of review is named and described in the Review tab. */
export const REVIEW_KINDS: Record<ReviewSource, { name: string; short: string; about: string }> = {
  code: { name: 'Draft review comments', short: 'Draft comments', about: 'Choo Choo drafts line comments with suggested changes. Edit or delete them, then post them to the PR yourself.' },
  security: { name: 'Security review', short: 'Security review', about: 'Drafts comments for security problems the same way, for you to edit and post.' },
  claude: { name: 'Claude Code /code-review', short: '/code-review', about: 'Claude Code\'s built-in bug hunt. Findings only; nothing is drafted or posted.' }
}

/**
 * A chat's review kind. /code-review chats from before `claude` existed were saved as `code`, so they're
 * told apart by their title.
 */
export const kindOf = (c: Pick<Chat, 'reviewKind' | 'title'>): ReviewSource =>
  c.reviewKind === 'claude' || (c.reviewKind !== 'security' && c.title === 'Claude Code review') ? 'claude' : (c.reviewKind ?? 'code')

/** A finding as shown in the diff, tagged with the review it came from and, for a draft, its id. */
export type TaggedFinding = ReviewFinding & { source: ReviewSource; id?: string; chatId?: string }

function latest(chats: Chat[], wsId: string, slot: 'main' | 'security') {
  return chats
    .filter((c) => c.workspaceId === wsId && c.review && (kindOf(c) === 'security') === (slot === 'security'))
    .sort((a, b) => b.createdAt - a.createdAt)[0]
}

/** Turns a review's findings into editable drafts, once per review chat. Deleting them all doesn't bring them back. */
export function seedPrepared(chatId: string, findings: ReviewFinding[]) {
  if (useStore.getState().preparedComments[chatId]) return
  setPrepared(chatId, () => findings.map((f) => ({ ...f, id: crypto.randomUUID() })))
}

function useReviewChat(wsId: string, slot: 'main' | 'security') {
  const chat = useStore((s) => latest(s.chats, wsId, slot))
  const kind: ReviewSource = chat ? kindOf(chat) : slot === 'security' ? 'security' : 'code'
  const items = useStore((s) => (chat ? s.items[chat.id] : undefined))
  const prepared = useStore((s) => (chat ? s.preparedComments[chat.id] : undefined))
  const running = chat?.status === 'running'
  useEffect(() => {
    if (chat && !items) void window.api.getChatItems(chat.id).then((it) => useStore.getState().setItems(chat.id, it))
  }, [chat?.id, !!items])
  const findings = useMemo(() => (items ? findingsFromItems(items) : null), [items])
  // Choo Choo's own reviews become drafts as soon as they finish; /code-review's only when asked.
  useEffect(() => {
    if (chat && findings && !running && !prepared && kind !== 'claude') seedPrepared(chat.id, findings)
  }, [chat?.id, findings, running, !!prepared, kind])
  return { chat, kind, findings, prepared, running }
}

export type ReviewState = ReturnType<typeof useReviewChat>

/** What the diff shows for one review: its unposted drafts once there are any, else its raw findings. */
function shown(r: ReviewState): TaggedFinding[] | null {
  if (r.chat && r.prepared) return r.prepared.filter((c) => !c.posted).map((c) => ({ ...c, source: r.kind, chatId: r.chat!.id }))
  return r.findings?.map((f) => ({ ...f, source: r.kind })) ?? null
}

/** The most recent review (draft comments or /code-review) and security review in a workspace, merged. */
export function useReview(wsId: string) {
  const code = useReviewChat(wsId, 'main')
  const security = useReviewChat(wsId, 'security')
  const findings = useMemo<TaggedFinding[] | null>(() => {
    const a = shown(code)
    const b = shown(security)
    return a || b ? [...(a ?? []), ...(b ?? [])] : null
  }, [code.findings, code.prepared, security.findings, security.prepared, code.kind])
  return { chat: code.chat ?? security.chat, code, security, findings, running: code.running || security.running }
}

/** One finding as a request to the agent: where, what is wrong, and the suggested change when there is one. */
function fixItem(f: ReviewFinding): string {
  const lines = [`${findingWhere(f)} (${f.severity}): ${f.message}`]
  if (f.fix) lines.push(`Suggested fix: ${f.fix}`)
  if (f.suggestion) lines.push(`Suggested replacement for ${f.line ? (f.startLine ? `lines ${f.startLine}-${f.line}` : `line ${f.line}`) : 'the lines'}:\n${suggestionBlock(f.suggestion, '')}`)
  return lines.join('\n')
}

export const fixMessage = (f: ReviewFinding) => `Fix this review finding in ${fixItem(f)}`

/** Every draft comment as one request to the agent, for a branch with no PR to post them to. */
export function draftsMessage(list: ReviewFinding[]): string {
  if (list.length === 1) return fixMessage(list[0])
  return [`Fix these ${list.length} review findings. Use the suggested replacements where they fit.`, ...list.map((f, i) => `${i + 1}. ${fixItem(f)}`)].join('\n\n')
}

/**
 * The question to ask before a new review of `kind` replaces the one in its slot (draft comments and
 * /code-review share one, security has its own), or null when no unposted drafts would be hidden.
 */
export function hiddenDraftsQuestion(kind: ReviewSource, main: PreparedComment[] | undefined, security: PreparedComment[] | undefined): string | null {
  const n = ((kind === 'security' ? security : main) ?? []).filter((c) => !c.posted).length
  if (!n) return null
  return `${n} unposted draft${n === 1 ? '' : 's'} from the last review will be hidden. Start a new review?`
}
