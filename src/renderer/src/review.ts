import { useEffect, useMemo } from 'react'
import type { Chat, ChatItem, ReviewFinding, Workspace } from '@shared/types'
import { commentText, findingWhere, preparedText, suggestionBlock } from '@shared/prReview'
import { discussionReply, discussPrompt, isDiscussMessage, parseDraftReply } from '@shared/draftDiscussion'
import { REVIEW_CRITERIA, SECURITY_RULES } from '@shared/agentRules'
import { clearDraftEdit, commitDraftEdit, setCodeComments, useStore, type CodeComment } from './store'
import { usePrDiffTarget, usePrReview } from './prReview'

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
          ...(typeof f.tldr === 'string' && f.tldr.trim() ? { tldr: f.tldr.trim() } : {}),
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
    if (it.kind === 'user' && isDiscussMessage(it.text)) continue // talking a draft over isn't a new review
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
      message: typeof f.failure_scenario === 'string' && f.failure_scenario ? `${f.summary} ${f.failure_scenario}` : f.summary,
      ...(typeof f.short_summary === 'string' && f.short_summary.trim() ? { tldr: f.short_summary.trim() } : {})
    }))
}

/** Runs Claude Code's built-in /code-review skill. */
export const CLAUDE_CODE_REVIEW_PROMPT = '/code-review'

const COMMENTS_FORMAT = [
  'Summarize briefly, then end your reply with every comment in a single ```json block: an array of',
  '{"file": "path/from/repo/root", "startLine": <first line, only for a range>, "line": <last line>, "severity": "high" | "medium" | "low", "tldr": "the gist", "message": "the comment", "suggestion": "replacement code"}.',
  '- Line numbers are in the new version of the file, on lines this branch added or changed where you can.',
  '- Write "message" as the review comment to the PR\'s author: what is wrong and why, in a sentence or two, plain and specific.',
  '- Set "tldr" to the gist of the comment in under 12 words, for a list the reviewer scans ("Retry loop never stops when the token expires").',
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
 * suggested changes. With the reviewer agent on, it adds the reviewer's stricter rules; `memory` is the
 * project memory block (memoryForReview in shared/reviewLessons.ts).
 */
export const REVIEW_PROMPT = (base: string, strict = false, memory = '') =>
  [
    `Review ${diffScope(base)}.`,
    DRAFT_ONLY,
    ...(memory ? ['', memory, ''] : []),
    'Look for bugs, missed edge cases, security problems, and code that does not match the conventions of this repo.',
    ...(strict ? ['', REVIEW_CRITERIA, ''] : []),
    ...COMMENTS_FORMAT
  ].join('\n')

export const SECURITY_REVIEW_PROMPT = (base: string, memory = '') =>
  [
    `Do a security review of ${diffScope(base)}, plus any code those changes reach.`,
    DRAFT_ONLY,
    ...(memory ? ['', memory, ''] : []),
    SECURITY_RULES,
    'Map critical and high severity to "high", medium to "medium", and low or informational to "low". Start each message with the CWE id when one fits.',
    ...COMMENTS_FORMAT
  ].join('\n')

/** Which review made a list: Choo Choo's draft comments, its security review, or Claude Code's /code-review. */
export type ReviewSource = 'code' | 'security' | 'claude'

/** How each kind of review is named and described in the Review tab. */
export const REVIEW_KINDS: Record<ReviewSource, { name: string; short: string; about: string }> = {
  code: { name: 'Draft review comments', short: 'Draft comments', about: 'AI drafts line comments, with suggested changes, into your GitHub review. Edit or delete them, then submit the review yourself.' },
  security: { name: 'Security review', short: 'Security review', about: 'Drafts comments for security problems into your review the same way.' },
  claude: { name: 'Claude Code /code-review', short: '/code-review', about: 'Claude Code\'s built-in bug hunt. Lists findings; add the ones you want to your review.' }
}

/**
 * A chat's review kind. /code-review chats from before `claude` existed were saved as `code`, so they're
 * told apart by their title.
 */
export const kindOf = (c: Pick<Chat, 'reviewKind' | 'title'>): ReviewSource =>
  c.reviewKind === 'claude' || (c.reviewKind !== 'security' && c.title === 'Claude Code review') ? 'claude' : (c.reviewKind ?? 'code')

/** A finding as shown in the diff, tagged with the review it came from. */
export type TaggedFinding = ReviewFinding & { source: ReviewSource }

function latest(chats: Chat[], wsId: string, slot: 'main' | 'security') {
  return chats
    .filter((c) => c.workspaceId === wsId && c.review && (kindOf(c) === 'security') === (slot === 'security'))
    .sort((a, b) => b.createdAt - a.createdAt)[0]
}

/** A finding as a draft in the person's GitHub review, with its suggested change in the text. */
export function findingDraft(f: ReviewFinding, extra: Partial<CodeComment> = {}): CodeComment {
  const end = f.line ?? 0
  const start = f.startLine && f.startLine < end ? f.startLine : end
  const text = f.suggestion ? preparedText(f) : f.fix ? `${f.message}\n\n${f.fix}` : f.message
  return { id: crypto.randomUUID(), file: f.file, start, end, side: 'new', code: '', text, aiText: text, dest: 'github', fromFinding: true, severity: f.severity, ...(f.tldr ? { tldr: f.tldr } : {}), ...extra }
}

/**
 * The workspace's comments after an AI review (`kind` code or security) in `chatId` finished: one GitHub
 * review draft per finding. Drafts from an earlier run of the same kind that the person hasn't edited
 * are replaced; edited ones, hand-written ones and the other kind's stay.
 */
export function withReviewDrafts(list: CodeComment[], chatId: string, kind: 'code' | 'security', findings: ReviewFinding[], commit?: string): CodeComment[] {
  const keep = list.filter((c) => !c.reviewChat || c.edited || c.reviewSource !== kind || c.reviewChat === chatId)
  if (keep.some((c) => c.reviewChat === chatId)) return keep
  return [...keep, ...findings.map((f) => findingDraft(f, { reviewChat: chatId, reviewSource: kind, ...(commit ? { commit } : {}) }))]
}

/**
 * Review chats started before drafting existed stay as findings, so an upgrade doesn't fill reviews with
 * old comments. Set the first time the app starts with this code, before any review can finish.
 */
const DRAFTS_SINCE = (() => {
  try {
    const v = Number(localStorage.getItem('reviewDraftsSince'))
    if (v > 0) return v
    const now = Date.now()
    localStorage.setItem('reviewDraftsSince', String(now))
    return now
  } catch {
    return 0
  }
})()

/** Review chats whose findings were already turned into drafts. Deleting every draft doesn't bring them back. */
function markDrafted(chatId: string) {
  const s = useStore.getState()
  if (s.draftedReviews.includes(chatId)) return
  const next = [...s.draftedReviews, chatId].slice(-200)
  s.set({ draftedReviews: next })
  try {
    localStorage.setItem('draftedReviews', JSON.stringify(next))
  } catch {
    /* storage unavailable */
  }
}

function useReviewChat(wsId: string, slot: 'main' | 'security') {
  const chat = useStore((s) => latest(s.chats, wsId, slot))
  const kind: ReviewSource = chat ? kindOf(chat) : slot === 'security' ? 'security' : 'code'
  const items = useStore((s) => (chat ? s.items[chat.id] : undefined))
  const drafted = useStore((s) => !!chat && s.draftedReviews.includes(chat.id))
  const running = chat?.status === 'running'
  useEffect(() => {
    if (chat && !items) void window.api.getChatItems(chat.id).then((it) => useStore.getState().setItems(chat.id, it))
  }, [chat?.id, !!items])
  const findings = useMemo(() => (items ? findingsFromItems(items) : null), [items])
  return { chat, kind, findings, drafted, running }
}

export type ReviewState = ReturnType<typeof useReviewChat>

/** The most recent review (draft comments or /code-review) and security review in a workspace. */
export function useReview(wsId: string) {
  const code = useReviewChat(wsId, 'main')
  const security = useReviewChat(wsId, 'security')
  // Findings that became drafts show as drafts; the rest (/code-review, or no PR to draft for) as findings.
  const findings = useMemo<TaggedFinding[] | null>(() => {
    const of = (r: ReviewState) => (r.drafted ? [] : (r.findings?.map((f) => ({ ...f, source: r.kind })) ?? null))
    const a = of(code)
    const b = of(security)
    return a || b ? [...(a ?? []), ...(b ?? [])] : null
  }, [code.findings, code.drafted, security.findings, security.drafted, code.kind])
  return { chat: code.chat ?? security.chat, code, security, findings, running: code.running || security.running }
}

/**
 * Turns a finished Draft review comments or Security review into drafts in the person's GitHub review,
 * once per review chat, as soon as the workspace has an open PR and its diff lines are known.
 */
export function useDraftReviewComments(ws: Workspace) {
  const { code, security } = useReview(ws.id)
  const review = usePrReview(ws)
  const open = review?.pr.state === 'OPEN'
  const pending = [code, security].filter((r) => r.chat && r.findings && !r.running && !r.drafted && r.kind !== 'claude' && r.chat.createdAt >= DRAFTS_SINCE)
  const target = usePrDiffTarget(ws, open && pending.length > 0)
  useEffect(() => {
    if (!open || !target) return
    for (const r of pending) {
      setCodeComments(ws.id, (list) => withReviewDrafts(list, r.chat!.id, r.kind === 'security' ? 'security' : 'code', r.findings!, target.head))
      markDrafted(r.chat!.id)
    }
  }, [open, target, pending.map((r) => r.chat!.id).join()])
}

/** One finding as a request to the agent: where, what is wrong, and the suggested change when there is one. */
function fixItem(f: ReviewFinding): string {
  const lines = [`${findingWhere(f)} (${f.severity}): ${f.message}`]
  if (f.fix) lines.push(`Suggested fix: ${f.fix}`)
  if (f.suggestion) lines.push(`Suggested replacement for ${f.line ? (f.startLine ? `lines ${f.startLine}-${f.line}` : `line ${f.line}`) : 'the lines'}:\n${suggestionBlock(f.suggestion, '')}`)
  return lines.join('\n')
}

export const fixMessage = (f: ReviewFinding) => `Fix this review finding in ${fixItem(f)}`


/**
 * Sends the person's note about an AI draft to the review chat that wrote it. Commits any unsaved
 * edit on that draft first so the agent always sees the latest version, and refuses while the review
 * chat is busy so two draft discussions never collide. The reply comes back through useAllDraftDiscussions.
 */
export async function discussDraft(wsId: string, c: CodeComment, note: string, code?: string[]) {
  const chatId = c.reviewChat
  if (!chatId || !note.trim()) return
  const st0 = useStore.getState()
  const chat = st0.chats.find((x) => x.id === chatId)
  if (chat?.status === 'running') throw new Error('The review agent is busy answering another note. Wait for it to finish first.')
  if (!commitDraftEdit(wsId, c.id)) throw new Error('Finish or cancel your blank edit on this comment first.')
  const st = useStore.getState()
  const live = (st.codeComments[wsId] ?? []).find((x) => x.id === c.id) ?? c
  if (!st.items[chatId]) st.setItems(chatId, await window.api.getChatItems(chatId))
  const where = `${live.file}:${live.start === live.end ? live.start : `${live.start}-${live.end}`}`
  const turn = crypto.randomUUID().slice(0, 8)
  setCodeComments(wsId, (list) => list.map((x) => (x.id === live.id ? { ...x, discussing: turn, discussion: [...(x.discussion ?? []), { who: 'you', text: note.trim() }] } : x)))
  try {
    await window.api.sendMessage(chatId, discussPrompt({ id: live.id, turn, where, text: live.text, code, note: note.trim() }))
  } catch (e) {
    stopDiscussing(wsId, live.id)
    throw e
  }
}

/** Stops waiting for an answer, e.g. when the review chat was stopped or failed. */
export function stopDiscussing(wsId: string, id: string, said?: string) {
  setCodeComments(wsId, (list) => list.map((x) => (x.id === id ? { ...x, discussing: undefined, ...(said ? { discussion: [...(x.discussion ?? []), { who: 'agent' as const, text: said }] } : {}) } : x)))
}

const fetchingDiscussionItems = new Set<string>()

/** Applies any completed draft discussion replies for one workspace. */
export function applyDraftDiscussions(wsId: string) {
  const s = useStore.getState()
  for (const c of s.codeComments[wsId] ?? []) {
    if (!c.discussing || !c.reviewChat) continue
    const chat = s.chats.find((x) => x.id === c.reviewChat)
    if (!chat) {
      stopDiscussing(wsId, c.id, 'The review chat is gone, so there was no answer.')
      continue
    }
    if (chat.status === 'running') continue
    const items = s.items[c.reviewChat]
    if (!items) {
      // Reload chat items from disk (e.g. after a restart or when DiffView wasn't open) so the answer isn't missed.
      if (!fetchingDiscussionItems.has(c.reviewChat)) {
        const cid = c.reviewChat
        fetchingDiscussionItems.add(cid)
        void window.api
          .getChatItems(cid)
          .then((it) => useStore.getState().setItems(cid, it))
          .catch(() => {})
          .finally(() => fetchingDiscussionItems.delete(cid))
      }
      continue
    }
    const r = discussionReply(items, c.id, c.discussing)
    if (!r.sent) continue
    if (r.text === null) {
      // The turn ended (something followed the message) without an answer: stopped or failed.
      if (r.followed) stopDiscussing(wsId, c.id, 'No answer: the review chat stopped. See it in the Review tab.')
      continue
    }
    const { reply, update } = parseDraftReply(r.text)
    const updatedText = update ? commentText(update.message, update.suggestion) : undefined
    if (updatedText && updatedText !== c.text) clearDraftEdit(wsId, c.id)
    setCodeComments(wsId, (list) =>
      list.map((x) => {
        if (x.id !== c.id) return x
        const next = updatedText || x.text
        const changed = next !== x.text
        return {
          ...x,
          discussing: undefined,
          discussion: [...(x.discussion ?? []), { who: 'agent' as const, text: reply || (changed ? 'Updated the comment.' : 'No change.') }],
          ...(changed ? { text: next, edited: true, tldr: undefined } : {})
        }
      })
    )
  }
}

/**
 * Watches pending draft discussions across every workspace so answers and rewritten drafts apply
 * immediately even when the diff is closed or the person switched to the review chat.
 */
export function useAllDraftDiscussions() {
  const sig = useStore((s) =>
    Object.entries(s.codeComments)
      .flatMap(([wsId, list]) =>
        list
          .filter((c) => c.discussing && c.reviewChat)
          .map((c) => `${wsId}:${c.id}:${c.discussing}:${s.chats.find((x) => x.id === c.reviewChat)?.status ?? 'gone'}:${s.items[c.reviewChat!]?.length ?? -1}`)
      )
      .join('|')
  )
  useEffect(() => {
    if (!sig) return
    for (const wsId of Object.keys(useStore.getState().codeComments)) applyDraftDiscussions(wsId)
  }, [sig])
}

/**
 * Puts the review chat's answers into the drafts being discussed in one workspace.
 */
export function useDraftDiscussions(wsId: string) {
  const sig = useStore((s) =>
    (s.codeComments[wsId] ?? [])
      .filter((c) => c.discussing && c.reviewChat)
      .map((c) => `${c.id}:${c.discussing}:${s.chats.find((x) => x.id === c.reviewChat)?.status ?? 'gone'}:${s.items[c.reviewChat!]?.length ?? -1}`)
      .join('|')
  )
  useEffect(() => {
    if (!sig) return
    applyDraftDiscussions(wsId)
  }, [sig, wsId])
}
