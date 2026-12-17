import { useEffect, useRef, useState } from 'react'
import type { ReviewFinding, Workspace } from '@shared/types'
import { memoryForReview, type ReviewMemory } from '@shared/reviewLessons'
import { normalizeReviewSettings } from '@shared/reviewUpdates'
import { findingWhere, preparedText } from '@shared/prReview'
import { diffBase } from '@shared/stack'
import { useStore, openDoc, newChatTab, reportError, reviewTarget, setCodeComments, destOf, refreshState } from '../store'
import { Menu, type MenuItem } from './Menu'
import { ProjectIcon } from './ProjectIcon'
import { usePrDiffTarget, usePrReview, useWorkspaceMode } from '../prReview'
import { CLAUDE_CODE_REVIEW_PROMPT, REVIEW_KINDS, REVIEW_PROMPT, SECURITY_REVIEW_PROMPT, findingDraft, useDraftReviewComments, useReview, type ReviewSource, type ReviewState, type TaggedFinding } from '../review'
import { SEVERITY_STYLE, sendFix } from './RightTabs'

const btn = 'rounded-md border border-line px-2 py-0.5 text-[12px] hover:bg-hover disabled:opacity-40'
const link = 'text-[12px] text-muted hover:text-fg'
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Starts an AI review of the branch in a new review chat. */
async function startReview(ws: Workspace, kind: ReviewSource) {
  const { extras, reviews } = useStore.getState().settings
  // Choo Choo's own reviews read the project's memory; Claude Code's /code-review runs as it is.
  const memory = kind !== 'claude' && normalizeReviewSettings(reviews).useMemory ? memoryForReview(await window.api.reviewMemory(ws.id).catch(() => null)) : ''
  await newChatTab(ws.id)
  const s = useStore.getState()
  const chatId = s.activeChat[ws.id]
  const base = diffBase(ws)
  try {
    const title = kind === 'security' ? 'Security review' : kind === 'claude' ? 'Claude Code review' : 'Review'
    s.upsertChat(await window.api.updateChat(chatId, { title, review: true, reviewKind: kind, ...(extras.agents.reviewer && kind === 'code' ? { model: 'opus' } : {}) }))
    await window.api.sendMessage(chatId, kind === 'security' ? SECURITY_REVIEW_PROMPT(base, memory) : kind === 'claude' ? CLAUDE_CODE_REVIEW_PROMPT : REVIEW_PROMPT(base, extras.agents.reviewer, memory))
  } catch (e) {
    reportError(e)
  }
}

/** Opens the first changed file's diff in the workspace so the person can start reading code right away. */
async function openFirstDiff(wsId: string) {
  try {
    const files = await window.api.getChanges(wsId)
    if (files.length) openDoc(wsId, { kind: 'diff', path: files[0].path })
    else useStore.getState().set({ rightTab: 'changes' })
  } catch (e) {
    reportError(e)
  }
}

/**
 * The top of the Review tab: run an AI review. Draft review comments and the security review write their
 * findings straight into "Your GitHub review" below as drafts to edit, delete or submit; Claude Code's
 * /code-review only lists findings, each of which can be added to the review.
 */
export function AgentReview({ ws }: { ws: Workspace }) {
  useDraftReviewComments(ws)
  const securityOn = useStore((s) => s.settings.extras.agents.securityReviewer)
  const stats = useStore((s) => s.stats[ws.id])
  const hasDiffOpen = useStore((s) => s.openDoc[ws.id]?.kind === 'diff')
  const review = usePrReview(ws)
  const open = review?.pr.state === 'OPEN'
  const { code, security } = useReview(ws.id)

  if (!code.chat && !security.chat)
    return (
      <div className="flex flex-col gap-2 px-3 pt-3">
        <div className="px-1 text-[12.5px] text-muted">{open ? 'Have AI draft comments for your review, then edit them and submit the review yourself.' : 'Have an agent review every change on this branch. Results show here and inline in the diff.'}</div>
        <ReviewMemoryLine ws={ws} boxed />
        <KindCard kind="code" primary onStart={() => void startReview(ws, 'code')} />
        {securityOn && <KindCard kind="security" onStart={() => void startReview(ws, 'security')} />}
        <KindCard kind="claude" onStart={() => void startReview(ws, 'claude')} />
        {!hasDiffOpen && (stats?.files ?? 0) > 0 && (
          <button
            className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-left text-[12.5px] text-muted hover:bg-hover hover:text-fg"
            onClick={() => void openFirstDiff(ws.id)}
            data-testid="start-reading-diff"
          >
            <span>Read the changed files yourself</span>
            <span className="text-[11.5px] text-faint">{plural(stats!.files, 'file')} ›</span>
          </button>
        )}
      </div>
    )

  const slots = [code, ...(security.chat ? [security] : [])]
  return (
    <div className="mx-3 mt-3 rounded-lg border border-line bg-bg">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <span className="flex-1 font-medium">AI review</span>
        <button disabled={code.running} className={btn} title={REVIEW_KINDS.code.about} onClick={() => void startReview(ws, 'code')} data-testid="draft-comments">
          {code.chat && code.kind === 'code' ? 'Redraft comments' : REVIEW_KINDS.code.short}
        </button>
        {securityOn && (
          <button disabled={security.running} className={btn} title={REVIEW_KINDS.security.about} onClick={() => void startReview(ws, 'security')}>
            {REVIEW_KINDS.security.short}
          </button>
        )}
        <button disabled={code.running} className={btn} title={REVIEW_KINDS.claude.about} onClick={() => void startReview(ws, 'claude')}>
          {REVIEW_KINDS.claude.short}
        </button>
      </div>
      <ReviewMemoryLine ws={ws} />
      {slots.map((r) => r.chat && <ReviewStatus key={r.chat.id} ws={ws} r={r} open={open} />)}
    </div>
  )
}

/** The memory an AI review here reads, refreshed when the workspace moves between projects or memory changes. */
function useReviewMemory(ws: Workspace): ReviewMemory | null | undefined {
  const [m, setM] = useState<ReviewMemory | null | undefined>(undefined)
  // Workspaces and groups are replaced on every state refresh, which is when memory may have changed too.
  const tick = useStore((s) => s.workspaces)
  useEffect(() => {
    let live = true
    window.api
      .reviewMemory(ws.id)
      .then((r) => live && setM(r))
      .catch(() => live && setM(null))
    return () => {
      live = false
    }
  }, [ws.id, ws.orchestratorId, tick])
  return m
}

/**
 * Which memory AI reviews here follow, with a menu to open the review in a project (or take it out of
 * one). See docs/prd/review-memory.md.
 */
export function ReviewMemoryLine({ ws, boxed }: { ws: Workspace; boxed?: boolean }) {
  const m = useReviewMemory(ws)
  const groups = useStore((s) => (s.settings.experimentalProjects ? s.groups : []))
  const on = useStore((s) => normalizeReviewSettings(s.settings.reviews).useMemory)
  const [menu, setMenu] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)
  if (m === undefined || ws.orchestrator) return null
  const group = m?.groupId ? groups.find((g) => g.id === m.groupId) : undefined
  if (!group && !groups.length && !m?.text.trim()) return null
  const move = async (groupId: string | null) => {
    try {
      await window.api.setWorkspaceProject(ws.id, groupId)
      await refreshState()
    } catch (e) {
      reportError(e)
    }
  }
  const items: MenuItem[] = [
    { kind: 'label', label: 'Review in a project' },
    ...groups.map((g): MenuItem => ({ label: g.name, icon: <ProjectIcon group={g} />, checked: g.id === m?.groupId, onClick: () => void move(g.id) })),
    ...(m?.groupId ? [{ kind: 'sep' } as MenuItem, { label: 'Take it out of the project', hint: 'Use the repo memory', onClick: () => void move(null) }] : [])
  ]
  const what = !m ? 'none' : m.kind === 'project' ? `${m.name} project` : `${m.name} repo`
  const detail = !on ? 'off in Settings › Reviews' : !m?.text.trim() ? 'empty' : m.lessons ? `${m.lessons} lesson${m.lessons === 1 ? '' : 's'}` : 'no lessons yet'
  return (
    <div className={`flex items-center gap-2 text-[12px] ${boxed ? 'rounded-lg border border-line px-3 py-2' : 'border-t border-line/60 px-3 py-1.5'}`} data-testid="review-memory">
      {group ? <ProjectIcon group={group} size={13} /> : <span className="text-faint">◇</span>}
      <span className={`min-w-0 flex-1 truncate ${on ? 'text-muted' : 'text-faint'}`} title={m ? `AI reviews here follow ${m.path}` : undefined}>
        Memory: <span className="text-fg">{what}</span>
        <span className="text-faint"> · {detail}</span>
      </span>
      {groups.length > 0 && (
        <button ref={btnRef} className={link} onClick={() => setMenu(true)} data-testid="review-project">
          {m?.groupId ? 'Change' : 'Open in project'}
        </button>
      )}
      {menu && <Menu anchor={btnRef.current} items={items} onClose={() => setMenu(false)} />}
    </div>
  )
}

function KindCard({ kind, primary, onStart }: { kind: ReviewSource; primary?: boolean; onStart: () => void }) {
  const k = REVIEW_KINDS[kind]
  return (
    <div className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="font-medium">{k.name}</div>
        <div className="text-[12px] text-muted">{k.about}</div>
      </div>
      <button className={primary ? 'shrink-0 rounded-md bg-fg px-3 py-1 font-medium text-bg hover:opacity-90' : 'shrink-0 rounded-md border border-line px-3 py-1 hover:bg-hover'} onClick={onStart}>
        {kind === 'claude' ? 'Run' : 'Start'}
      </button>
    </div>
  )
}

/** One review's line in the AI review box: what it's doing, and where its results went. */
function ReviewStatus({ ws, r, open }: { ws: Workspace; r: ReviewState; open: boolean }) {
  const chat = r.chat!
  const drafts = useStore((s) => (s.codeComments[ws.id] ?? []).filter((c) => c.reviewChat === chat.id).length)
  const hasDiffOpen = useStore((s) => s.openDoc[ws.id]?.kind === 'diff')
  const status = r.running
    ? r.kind === 'claude'
      ? 'Reviewing…'
      : 'Drafting comments…'
    : r.drafted
      ? r.findings?.length
        ? `Drafted ${plural(r.findings.length, 'comment')}${drafts ? ' into your review' : ''}.`
        : 'No issues found.'
      : r.findings
        ? r.findings.length
          ? `${plural(r.findings.length, 'finding')}${r.kind !== 'claude' && !open ? '. Open a PR to draft them as review comments.' : ''}`
          : 'No issues found.'
        : 'No findings parsed.'
  return (
    <div className="border-t border-line/60 px-3 py-2">
      <div className="flex items-center gap-2">
        <span className="text-[12px] font-medium">{REVIEW_KINDS[r.kind].name}</span>
        <span className={`min-w-0 flex-1 truncate text-[12px] ${r.running ? 'text-accent' : 'text-muted'}`}>{status}</span>
        {r.running && !hasDiffOpen && (
          <button className={link} title="Open the first changed file so you can read the code while the agent drafts comments" onClick={() => void openFirstDiff(ws.id)}>
            Read diff
          </button>
        )}
        <button className={link} onClick={() => useStore.getState().setActiveChat(ws.id, chat.id)}>
          Open chat
        </button>
      </div>
    </div>
  )
}

/** True when a finding is already a draft comment in the workspace. */
function isDrafted(list: { fromFinding?: boolean; file: string; end: number; text: string }[], f: ReviewFinding) {
  return list.some((c) => c.fromFinding && c.file === f.file && c.end === (f.line ?? 0) && c.text.startsWith(f.message.trim()))
}

/**
 * Findings that aren't drafts in the review: Claude Code's /code-review, or any review on a branch with
 * no open PR. Each can join the review as a draft comment, or go to the agent to fix.
 */
export function AgentFindings({ ws }: { ws: Workspace }) {
  const { mode } = useWorkspaceMode(ws)
  const theirs = useStore((s) => !!reviewTarget(s.prReview[ws.id], mode))
  const review = usePrReview(ws)
  const open = review?.pr.state === 'OPEN'
  const { findings, running } = useReview(ws.id)
  const comments = useStore((s) => s.codeComments[ws.id]) ?? []
  const target = usePrDiffTarget(ws, open && !!findings?.length)
  if (!findings?.length || running) return null
  const add = (list: TaggedFinding[]) =>
    setCodeComments(ws.id, (cur) => [...cur, ...list.filter((f) => !isDrafted(cur, f)).map((f) => findingDraft(f, target?.head ? { commit: target.head } : {}))])
  const left = findings.filter((f) => !isDrafted(comments.filter((c) => destOf(c) === 'github'), f))
  return (
    <div className="mx-3 mt-3 rounded-lg border border-line bg-bg">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="flex-1 font-medium">Findings</span>
        {open && left.length > 1 && (
          <button className={btn} onClick={() => add(left)}>
            Add all {left.length} to review
          </button>
        )}
      </div>
      {findings.map((f, i) => {
        const inReview = !left.includes(f)
        return (
          <div key={i} className="group border-t border-line/60 px-3 py-2 first:border-t-0" data-testid="review-finding">
            <div className="flex items-center gap-2">
              <span className={`text-[11px] font-medium uppercase ${SEVERITY_STYLE[f.severity]}`}>{f.severity}</span>
              {f.source === 'security' && <span className="rounded bg-del/10 px-1 text-[10px] text-del">security</span>}
              <button className="min-w-0 flex-1 truncate text-left font-mono text-[11px] text-muted hover:text-fg" title="Open in the diff" onClick={() => openDoc(ws.id, { kind: 'diff', path: f.file, line: f.line })}>
                {findingWhere(f)}
              </button>
              {open && (
                <button className={link} disabled={inReview} onClick={() => add([f])}>
                  {inReview ? 'In your review' : 'Add to review'}
                </button>
              )}
              {!theirs && (
                <button className={`hidden group-hover:block ${link}`} onClick={() => void sendFix(ws, f)}>
                  Fix
                </button>
              )}
            </div>
            <div className="selectable mt-1 whitespace-pre-wrap">{f.suggestion ? preparedText({ message: f.message }) : f.message}</div>
            {f.fix && !f.suggestion && <div className="mt-1 text-muted">{f.fix}</div>}
            {f.suggestion && <pre className="mt-1 overflow-x-auto rounded border border-line px-2 py-1 font-mono text-[11.5px] text-add">{f.suggestion}</pre>}
          </div>
        )
      })}
    </div>
  )
}
