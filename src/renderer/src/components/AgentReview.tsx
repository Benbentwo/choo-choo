import { useState } from 'react'
import type { Workspace } from '@shared/types'
import { findingWhere, preparedProblem, type PreparedComment } from '@shared/prReview'
import { diffBase } from '@shared/stack'
import { useStore, openDoc, newChatTab, reportError, reviewTarget, setPrepared } from '../store'
import { usePrDiffTarget, usePrReview, sendToAgent, useWorkspaceMode } from '../prReview'
import { CLAUDE_CODE_REVIEW_PROMPT, REVIEW_KINDS, REVIEW_PROMPT, SECURITY_REVIEW_PROMPT, draftsMessage, hiddenDraftsQuestion, seedPrepared, useReview, type ReviewSource, type ReviewState } from '../review'
import { SEVERITY_STYLE, sendFix } from './RightTabs'
import { IconGithub, IconX } from '../icons'

const btn = 'rounded-md border border-line px-2 py-0.5 text-[12px] hover:bg-hover disabled:opacity-40'
const link = 'text-[12px] text-muted hover:text-fg'
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * The Review tab's agent reviews. Choo Choo's own review drafts PR comments with suggested changes that
 * the person edits, deletes and posts as one GitHub review; Claude Code's /code-review only lists findings.
 */
export function AgentReview({ ws }: { ws: Workspace }) {
  const { mode } = useWorkspaceMode(ws)
  const theirs = useStore((s) => !!reviewTarget(s.prReview[ws.id], mode))
  const extras = useStore((s) => s.settings.extras)
  const review = usePrReview(ws)
  const pr = review?.pr.state === 'OPEN' ? review.pr : null
  const { code, security } = useReview(ws.id)
  const [busy, setBusy] = useState(false)
  const [posted, setPosted] = useState<{ url: string; number: number; inline: number; inBody: number } | null>(null)
  const securityOn = extras.agents.securityReviewer

  const start = async (kind: ReviewSource) => {
    const question = hiddenDraftsQuestion(kind, code.prepared, security.prepared)
    if (question && !confirm(question)) return
    await newChatTab(ws.id)
    const s = useStore.getState()
    const chatId = s.activeChat[ws.id]
    const base = diffBase(ws)
    try {
      const title = kind === 'security' ? 'Security review' : kind === 'claude' ? 'Claude Code review' : 'Review'
      s.upsertChat(await window.api.updateChat(chatId, { title, review: true, reviewKind: kind, ...(extras.agents.reviewer && kind === 'code' ? { model: 'opus' } : {}) }))
      await window.api.sendMessage(chatId, kind === 'security' ? SECURITY_REVIEW_PROMPT(base) : kind === 'claude' ? CLAUDE_CODE_REVIEW_PROMPT : REVIEW_PROMPT(base, extras.agents.reviewer))
    } catch (e) {
      reportError(e)
    }
  }

  const slots = [code, ...(security.chat ? [security] : [])]
  const drafts = slots.flatMap((r) => (r.chat && r.prepared ? r.prepared.filter((c) => !c.posted).map((c) => ({ c, chatId: r.chat!.id })) : []))
  const target = usePrDiffTarget(ws, !!pr && drafts.length > 0)
  const outside = target ? drafts.filter(({ c }) => preparedProblem(c, target)).length : 0
  // Usually local commits that aren't pushed yet: no line number can be trusted, so all go in the summary.
  const behind = !!target && !target.headMatches
  const outsideNote = !pr
    ? ''
    : behind
      ? `This worktree isn't on PR #${pr.number}'s latest commit (push or pull first), so all ${plural(drafts.length, 'comment')} would go in the review's summary instead of on their lines.`
      : outside
        ? `${plural(outside, 'comment')} on lines outside the PR's diff will go in the review's summary instead of inline.`
        : ''

  const post = async () => {
    if (!pr) return
    const n = drafts.length
    if (!confirm(`Post ${plural(n, 'comment')} to PR #${pr.number} as one review from your GitHub account?${outsideNote ? `\n\n${outsideNote}` : ''}`)) return
    setBusy(true)
    try {
      const r = await window.api.postPreparedComments(ws.id, drafts.map((d) => d.c))
      const done = new Set([...r.inline, ...r.inBody])
      for (const chatId of new Set(drafts.map((d) => d.chatId))) setPrepared(chatId, (list) => list.map((c) => (done.has(c.id) ? { ...c, posted: true } : c)))
      setPosted({ url: r.url, number: r.number, inline: r.inline.length, inBody: r.inBody.length })
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }

  if (!code.chat && !security.chat)
    return (
      <div className="flex flex-col gap-2 p-4">
        <div className="text-muted">Have an agent review every change on this branch. Results show here and inline in the diff.</div>
        <KindCard kind="code" primary onStart={() => void start('code')} />
        {securityOn && <KindCard kind="security" onStart={() => void start('security')} />}
        <KindCard kind="claude" onStart={() => void start('claude')} />
      </div>
    )

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 px-4 py-2">
        <span className="flex-1 text-[12px] text-faint">Run:</span>
        <button disabled={code.running} className={btn} title={REVIEW_KINDS.code.about} onClick={() => void start('code')}>
          {REVIEW_KINDS.code.short}
        </button>
        {securityOn && (
          <button disabled={security.running} className={btn} title={REVIEW_KINDS.security.about} onClick={() => void start('security')}>
            {REVIEW_KINDS.security.short}
          </button>
        )}
        <button disabled={code.running} className={btn} title={REVIEW_KINDS.claude.about} onClick={() => void start('claude')}>
          {REVIEW_KINDS.claude.short}
        </button>
      </div>
      {posted && (
        <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-add/40 bg-add/10 px-3 py-2 text-[12.5px]">
          <span className="flex-1">
            Posted a review on PR #{posted.number} with {plural(posted.inline, 'line comment')}
            {posted.inBody ? `; ${plural(posted.inBody, 'comment')} went in the summary because ${posted.inBody === 1 ? 'it' : 'they'} couldn't be placed on ${posted.inBody === 1 ? 'its' : 'their'} lines in the PR's diff` : ''}.
          </span>
          {posted.url && (
            <button className="text-muted hover:text-fg" onClick={() => void window.api.openExternal(posted.url)}>
              Open
            </button>
          )}
          <button title="Dismiss" className="text-faint hover:text-fg" onClick={() => setPosted(null)}>
            <IconX width={11} height={11} />
          </button>
        </div>
      )}
      {slots.map((r) => r.chat && <ReviewSection key={r.chat.id} ws={ws} r={r} canFix={!theirs} />)}
      {drafts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3">
          {pr ? (
            <>
              <button className="flex items-center gap-1.5 rounded-md bg-sky-400 px-2.5 py-1 text-[12.5px] font-medium text-[#0f1420] disabled:opacity-40" disabled={busy} onClick={() => void post()}>
                <IconGithub width={12} height={12} />
                {busy ? 'Posting…' : `Post ${plural(drafts.length, 'comment')} to PR #${pr.number}`}
              </button>
              <span className={`text-[12px] ${behind ? 'text-amber-400' : 'text-faint'}`}>{behind ? `Worktree isn't on the PR's latest commit: all would go in the summary.` : outside ? `${outside} outside the PR's diff will go in the summary.` : 'Posted as one review, after you confirm.'}</span>
            </>
          ) : (
            <span className="text-[12px] text-faint">No open PR to post to.</span>
          )}
          {!theirs && (
            <button className={`${btn} ml-auto`} onClick={() => void sendToAgent(ws, draftsMessage(drafts.map((d) => d.c)))}>
              Send all to agent
            </button>
          )}
        </div>
      )}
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

function ReviewSection({ ws, r, canFix }: { ws: Workspace; r: ReviewState; canFix: boolean }) {
  const chat = r.chat!
  const k = REVIEW_KINDS[r.kind]
  const open = r.prepared?.filter((c) => !c.posted) ?? []
  const status = r.running
    ? 'reviewing…'
    : r.prepared
      ? `${plural(open.length, 'draft')}${r.prepared.length > open.length ? ` · ${r.prepared.length - open.length} posted` : ''}`
      : r.findings
        ? plural(r.findings.length, 'finding')
        : 'no findings parsed'
  return (
    <div className="border-t border-line">
      <div className="flex items-center gap-2 px-4 pt-2">
        <span className="font-medium">{k.name}</span>
        <span className="min-w-0 flex-1 truncate text-[12px] text-muted">{status}</span>
        <button className={link} onClick={() => useStore.getState().setActiveChat(ws.id, chat.id)}>
          Open chat
        </button>
      </div>
      <div className="px-4 pb-2 text-[12px] text-faint">{k.about}</div>
      {r.prepared ? (
        <>
          {r.prepared.length === 0 && !r.running && <div className="px-4 pb-2 text-muted">{r.findings?.length ? 'All drafts deleted.' : 'No issues found.'}</div>}
          {r.prepared.map((c) => (
            <DraftItem key={c.id} ws={ws} c={c} chatId={chat.id} security={r.kind === 'security'} canFix={canFix} />
          ))}
        </>
      ) : (
        <>
          {r.findings?.length === 0 && !r.running && <div className="px-4 pb-2 text-muted">No issues found.</div>}
          {!!r.findings?.length && !r.running && (
            <div className="px-4 pb-2">
              <button className={btn} title="Copy these findings into draft PR comments you can edit and post" onClick={() => seedPrepared(chat.id, r.findings!)}>
                Turn into draft comments
              </button>
            </div>
          )}
          {r.findings?.map((f, i) => (
            <div key={i} className="group border-t border-line/60 px-4 py-2">
              <button className="flex w-full items-center gap-2 text-left" onClick={() => openDoc(ws.id, { kind: 'diff', path: f.file, line: f.line })}>
                <span className={`text-[11px] font-medium uppercase ${SEVERITY_STYLE[f.severity]}`}>{f.severity}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted">{findingWhere(f)}</span>
              </button>
              <div className="selectable mt-1">{f.message}</div>
              {canFix && (
                <button className={`mt-1 hidden group-hover:block ${link}`} onClick={() => void sendFix(ws, f)}>
                  Ask the agent to fix this
                </button>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  )
}

function DraftItem({ ws, c, chatId, security, canFix }: { ws: Workspace; c: PreparedComment; chatId: string; security: boolean; canFix: boolean }) {
  const [editing, setEditing] = useState(false)
  const [body, setBody] = useState(c.message)
  const [sugg, setSugg] = useState(c.suggestion ?? '')
  const update = (patch: Partial<PreparedComment>) => setPrepared(chatId, (list) => list.map((x) => (x.id === c.id ? { ...x, ...patch } : x)))
  const remove = () => setPrepared(chatId, (list) => list.filter((x) => x.id !== c.id))
  const edit = () => {
    setBody(c.message)
    setSugg(c.suggestion ?? '')
    setEditing(true)
  }
  const save = () => {
    if (!body.trim()) return
    update({ message: body.trim(), suggestion: sugg.replace(/\n+$/, '') || undefined })
    setEditing(false)
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      save()
    } else if (e.key === 'Escape') setEditing(false)
  }
  const field = 'w-full resize-y rounded-md border border-line bg-panel px-2 py-1.5 outline-none placeholder:text-faint'
  return (
    <div className={`group border-t border-line/60 px-4 py-2 ${c.posted ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-2">
        <span className={`text-[11px] font-medium uppercase ${SEVERITY_STYLE[c.severity]}`}>{c.severity}</span>
        {security && <span className="rounded bg-del/10 px-1 text-[10px] text-del">security</span>}
        {c.posted && <span className="rounded bg-add/10 px-1 text-[10px] text-add">posted</span>}
        <button className="min-w-0 flex-1 truncate text-left font-mono text-[11px] text-muted hover:text-fg" title="Open in the diff" onClick={() => openDoc(ws.id, { kind: 'diff', path: c.file, line: c.line })}>
          {findingWhere(c)}
        </button>
        {!c.posted && !editing && (
          <span className="hidden items-center gap-2 group-hover:flex">
            <button className={link} onClick={edit}>
              Edit
            </button>
            <button title="Delete this draft" className="text-faint hover:text-fg" onClick={remove}>
              <IconX width={11} height={11} />
            </button>
          </span>
        )}
      </div>
      {editing ? (
        <div className="mt-1 flex flex-col gap-1.5" onKeyDown={keys}>
          <textarea autoFocus rows={3} className={field} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Comment" />
          <textarea
            rows={Math.min(12, Math.max(2, sugg.split('\n').length + 1))}
            className={`${field} font-mono text-[11.5px]`}
            value={sugg}
            onChange={(e) => setSugg(e.target.value)}
            placeholder={c.line ? `Suggested change (optional): the code that replaces ${c.startLine ? `lines ${c.startLine}-${c.line}` : `line ${c.line}`}` : 'Suggested change (optional)'}
            spellCheck={false}
          />
          <div className="flex items-center gap-2">
            <button className="rounded-md bg-fg px-2.5 py-0.5 text-[12px] font-medium text-bg disabled:opacity-40" disabled={!body.trim()} onClick={save}>
              Save
            </button>
            <button className={btn} onClick={() => setEditing(false)}>
              Cancel
            </button>
            <span className="text-[11px] text-faint">⌘↵ to save</span>
          </div>
        </div>
      ) : (
        <>
          <div className="selectable mt-1 whitespace-pre-wrap">{c.message}</div>
          {c.suggestion && (
            <div className="mt-1.5 overflow-hidden rounded-md border border-line">
              <div className="border-b border-line bg-raised px-2 py-0.5 text-[11px] text-faint">Suggested change</div>
              <pre className="selectable overflow-x-auto bg-panel px-2 py-1 font-mono text-[11.5px] text-add">{c.suggestion}</pre>
            </div>
          )}
          {canFix && !c.posted && (
            <button className={`mt-1 hidden group-hover:block ${link}`} onClick={() => void sendFix(ws, c)}>
              Ask the agent to fix this
            </button>
          )}
        </>
      )}
    </div>
  )
}
