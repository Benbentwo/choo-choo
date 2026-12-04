import { useEffect, useState } from 'react'
import type { Workspace } from '@shared/types'
import { draftProblem, goesInSummary, isTheirs, summaryWith, type ReviewEvent } from '@shared/prReview'
import { useStore, goToDraft, editCodeComment, gist, reviewOrder, setCodeComments, destOf, codeCommentsMessage, reviewTarget, reportError, removeCodeComment, setDroppedDrafts, type CodeComment } from '../store'
import { draftChanges, type ReviewMemory } from '@shared/reviewLessons'
import { normalizeReviewSettings } from '@shared/reviewUpdates'
import { usePrDiffTarget, usePrReview, sendToAgent, useWorkspaceMode } from '../prReview'
import { IconBot, IconGithub, IconX } from '../icons'
import { SEVERITY_STYLE } from './RightTabs'
import { CommentBody, DraftEditor, DraftText } from './DraftComment'

const EVENTS: { id: ReviewEvent; label: string; theirsOnly?: boolean }[] = [
  { id: 'COMMENT', label: 'Comment' },
  { id: 'APPROVE', label: 'Approve', theirsOnly: true },
  { id: 'REQUEST_CHANGES', label: 'Request changes', theirsOnly: true }
]

const lines = (c: CodeComment) => (c.start === c.end ? `${c.start}` : `${c.start}-${c.end}`)
const where = (c: CodeComment) => (c.end > 0 ? `${c.file.split('/').pop()}:${lines(c)}` : c.file.split('/').pop())

/**
 * The person's GitHub review, as on github.com's "Finish your review": every draft comment, whether
 * written by hand in a diff or drafted by an AI review, then a summary, Comment / Approve / Request
 * changes and one Submit. Below it, the comments queued for the agent.
 */
export function ReviewDrafts({ ws }: { ws: Workspace }) {
  const all = useStore((s) => s.codeComments[ws.id]) ?? []
  const current = useStore((s) => s.currentDraft[ws.id])
  const draftNav = useStore((s) => s.draftNav)
  // Previous / Next in the diff move the highlight here too; keep it on screen.
  useEffect(() => {
    if (current) document.querySelector(`[data-draft-row="${current}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [current, draftNav])
  const review = usePrReview(ws)
  const open = review?.pr.state === 'OPEN'
  const theirs = open && isTheirs(review?.info)
  const { mode } = useWorkspaceMode(ws)
  const reviewing = open && mode === 'review'
  const github = reviewOrder(all)
  const agent = all.filter((c) => destOf(c) === 'agent')
  const target = usePrDiffTarget(ws, open && github.length > 0)
  const [body, setBody] = useState('')
  const [event, setEvent] = useState<ReviewEvent>('COMMENT')
  const [busy, setBusy] = useState(false)
  const [posted, setPosted] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [learned, setLearned] = useState<{ busy: boolean; lessons: string[]; memory?: ReviewMemory | null; error?: string } | null>(null)
  // Drafts GitHub won't take on their lines go in the summary; other problems block the submit.
  const outside = new Set(github.filter((c) => goesInSummary(c, target)).map((c) => c.id))
  const problems = new Map(github.map((c) => [c.id, outside.has(c.id) ? null : draftProblem(c, target)] as const))
  const blocked = github.some((c) => problems.get(c.id))
  // Comments the person started in a review on github.com: Submit finishes that review, with these in it.
  const onGithub = open ? (review?.info.pending?.length ?? 0) : 0
  const needsText = event !== 'APPROVE' && !github.length && !onGithub && !body.trim()
  const ai = github.filter((c) => c.reviewChat).length

  const submit = async () => {
    setBusy(true)
    try {
      const inline = github.filter((c) => !outside.has(c.id))
      const r = await window.api.submitPrReview(ws.id, inline, summaryWith(body, github.filter((c) => outside.has(c.id))), event)
      setCodeComments(ws.id, (list) => list.filter((c) => destOf(c) !== 'github'))
      void learn(draftChanges(github, useStore.getState().droppedDrafts[ws.id] ?? []))
      setDroppedDrafts(ws.id, () => [])
      setBody('')
      setEvent('COMMENT')
      setPosted(r.url || review?.pr.url || '')
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }
  // What the person changed in the AI's drafts goes to the review's memory as lessons (Settings › Reviews).
  const learn = async ({ changes, kept }: ReturnType<typeof draftChanges>) => {
    if (!changes.length || !normalizeReviewSettings(useStore.getState().settings.reviews).learnFromEdits) return setLearned(null)
    setLearned({ busy: true, lessons: [] })
    try {
      const r = await window.api.learnFromReview(ws.id, changes, kept)
      setLearned({ busy: false, lessons: r.lessons, memory: r.memory })
    } catch (e) {
      setLearned({ busy: false, lessons: [], error: e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e) })
    }
  }
  const sendAgent = async () => {
    await sendToAgent(ws, codeCommentsMessage(agent, '', reviewTarget(review, mode)))
    setCodeComments(ws.id, (list) => list.filter((c) => destOf(c) !== 'agent'))
  }
  const remove = (id: string) => removeCodeComment(ws.id, id)
  const update = (id: string, patch: Partial<CodeComment>) => setCodeComments(ws.id, (list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const link = 'text-[12px] text-faint hover:text-fg'
  const item = (c: CodeComment, i: number) => {
    const d = destOf(c)
    const isEditing = editing === c.id
    return (
      <div key={c.id} className={`group flex items-start gap-2 border-t border-line/60 px-3 py-2 ${current === c.id ? 'bg-raised' : ''}`} data-testid="review-draft" data-draft-row={c.id} aria-current={current === c.id || undefined}>
        <span className="mt-0.5 w-4 shrink-0 text-right text-[11px] text-faint">{i + 1}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <button className="min-w-0 truncate text-left font-mono text-[11px] text-faint hover:text-fg" title={`Open ${c.file} in the diff`} onClick={() => goToDraft(ws.id, c)}>
              {where(c)}
            </button>
            {c.severity && <span className={`text-[10.5px] font-medium uppercase ${SEVERITY_STYLE[c.severity]}`}>{c.severity}</span>}
            {c.reviewChat && <span className="rounded bg-raised px-1 text-[10.5px] text-muted">{c.reviewSource === 'security' ? 'AI security' : 'AI draft'}{c.edited ? ', edited' : ''}</span>}
            {c.fromFinding && !c.reviewChat && <span className="rounded bg-raised px-1 text-[10.5px] text-muted">from a finding</span>}
            <span className="flex-1" />
            {!isEditing && (
              <span className="hidden items-center gap-2 group-hover:flex">
                <button className={link} onClick={() => setEditing(c.id)}>
                  Edit
                </button>
                {open && (
                  <button className={link} title={d === 'github' ? 'Ask the agent about it instead of posting it' : 'Add it to your GitHub review'} onClick={() => update(c.id, { dest: d === 'github' ? 'agent' : 'github' })}>
                    {d === 'github' ? 'To agent' : 'To review'}
                  </button>
                )}
                <button title="Delete this comment" aria-label="Delete this comment" className="text-faint hover:text-fg" onClick={() => remove(c.id)}>
                  <IconX width={11} height={11} />
                </button>
              </span>
            )}
          </div>
          {isEditing ? (
            <DraftEditor
              text={c.text}
              lines={c.end > 0 ? (c.start === c.end ? `line ${c.start}` : `lines ${lines(c)}`) : undefined}
              onCancel={() => setEditing(null)}
              onSave={(text) => {
                editCodeComment(ws.id, c.id, text)
                setEditing(null)
              }}
            />
          ) : (
            // An AI draft shows its gist; the whole comment and its suggested change are in the diff, a click away.
            <button className="block w-full text-left" onClick={() => goToDraft(ws.id, c)} title="Open it in the diff">
              {c.reviewChat ? <div data-testid="draft-tldr"><CommentBody className="line-clamp-2" text={gist(c)} /></div> : <DraftText text={c.text} clamp={d === 'agent'} />}
            </button>
          )}
          {d === 'github' && outside.has(c.id) && <div className="mt-0.5 text-[11.5px] text-faint">Goes in the review's summary: GitHub only takes line comments on lines in the PR's diff.</div>}
          {problems.get(c.id) && d === 'github' && <div className="mt-0.5 text-[11.5px] text-amber-400">{problems.get(c.id)}</div>}
          {c.stale && d === 'agent' && <div className="mt-0.5 text-[11.5px] text-amber-400">New commits changed these lines.</div>}
        </div>
        {c.stale && (
          <button className="mt-0.5 text-[12px] text-amber-400 hover:text-fg" title="It still applies: keep it on these lines" onClick={() => update(c.id, { stale: false })}>
            Keep
          </button>
        )}
      </div>
    )
  }

  const showGithub = open && (theirs || github.length > 0 || onGithub > 0)
  if (!showGithub && !agent.length && !posted) return null
  return (
    <div className="flex flex-col gap-3 px-3 pt-3 pb-1">
      {posted !== null && (
        <div className="flex items-center gap-2 rounded-lg border border-add/40 bg-add/10 px-3 py-2 text-[12.5px]">
          <span className="flex-1">Review posted to GitHub.</span>
          {posted && (
            <button className="text-muted hover:text-fg" onClick={() => void window.api.openExternal(posted)}>
              Open
            </button>
          )}
          <button title="Dismiss" className="text-faint hover:text-fg" onClick={() => (setPosted(null), setLearned(null))}>
            <IconX width={11} height={11} />
          </button>
        </div>
      )}
      {posted !== null && learned && <Learned l={learned} />}
      {showGithub && (
        <div className="rounded-lg border border-line bg-bg">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2 font-medium">
            <IconGithub /> Your GitHub review
            {github.length > 0 && (
              <button className="ml-auto text-[12px] font-normal text-sky-400 hover:underline" title="Open each draft on its code in turn, to edit it before you submit" onClick={() => goToDraft(ws.id, github.find((c) => c.id === current) ?? github[0])}>
                {github.some((c) => c.id === current) ? 'Continue in diff' : 'Go through in diff'}
              </button>
            )}
            <span className={`${github.length ? '' : 'ml-auto '}rounded-full bg-raised px-2 text-[11px] font-normal text-muted`}>{github.length ? `${github.length} draft${github.length === 1 ? '' : 's'}${ai ? `, ${ai} from AI` : ''}, not posted yet` : 'empty'}</span>
          </div>
          {github.length === 0 && <div className="px-3 py-2 text-[12.5px] text-faint">Draft comments with AI above, or click a line number in a diff to comment. Comments stay here as drafts until you submit.</div>}
          {github.map(item)}
          {onGithub > 0 && (
            <div className="border-t border-line/60 px-3 py-2 text-[12px] text-muted">
              Also submits {onGithub === 1 ? 'the comment' : `the ${onGithub} comments`} you started in a review on github.com. They show in the diff, where you can edit or delete them.
            </div>
          )}
          <div className="border-t border-line/60 px-3 pt-2">
            <textarea
              rows={2}
              className="w-full resize-none rounded-md border border-line bg-panel px-2 py-1.5 outline-none placeholder:text-faint"
              placeholder={outside.size ? `Summary (optional). ${outside.size} comment${outside.size === 1 ? '' : 's'} off the diff will be added below it.` : 'Summary (optional)'}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1 px-3 py-1.5">
            {EVENTS.filter((e) => theirs || !e.theirsOnly).map((e) => (
              <label key={e.id} className="flex cursor-pointer items-center gap-2 text-[12.5px]">
                <input type="radio" name={`review-event-${ws.id}`} className="accent-sky-400" checked={event === e.id} onChange={() => setEvent(e.id)} />
                {e.label}
              </label>
            ))}
          </div>
          <div className="flex items-center gap-2 px-3 pt-1 pb-3">
            <button
              className="rounded-md bg-sky-400 px-2.5 py-1 text-[12.5px] font-medium text-[#0f1420] disabled:opacity-40"
              disabled={busy || blocked || needsText || (github.length > 0 && !target)}
              title={blocked ? 'Fix or move the comments marked above first' : needsText ? 'Add a comment or a summary' : undefined}
              onClick={() => void submit()}
            >
              {busy ? 'Submitting…' : 'Submit review to GitHub'}
            </button>
            {github.length > 0 && (
              <button className="rounded-md border border-line px-2.5 py-1 text-[12.5px] text-muted hover:bg-hover" onClick={() => (setCodeComments(ws.id, (list) => list.filter((c) => destOf(c) !== 'github')), setDroppedDrafts(ws.id, () => []))}>
                Discard
              </button>
            )}
          </div>
        </div>
      )}
      {agent.length > 0 && (
        <div className="rounded-lg border border-line bg-bg">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2 font-medium">
            <IconBot /> Queued for the agent
            <span className="ml-auto rounded-full bg-violet-400/15 px-2 text-[11px] font-normal text-violet-400">{agent.length}</span>
          </div>
          {agent.map(item)}
          <div className="flex items-center gap-2 px-3 pt-1 pb-3">
            <button className="rounded-md bg-violet-400 px-2.5 py-1 text-[12.5px] font-medium text-[#16121f]" onClick={() => void sendAgent()}>
              Send to agent
            </button>
            <span className="text-[12px] text-faint">{reviewing ? 'It answers and suggests changes; it won\'t push.' : 'or press ↵ in the chat'}</span>
          </div>
        </div>
      )}
    </div>
  )
}

/** After a submit: the review lessons saved from what the person changed in the AI's drafts. */
function Learned({ l }: { l: { busy: boolean; lessons: string[]; memory?: ReviewMemory | null; error?: string } }) {
  const where = l.memory ? (l.memory.kind === 'project' ? `the ${l.memory.name} project's memory` : `${l.memory.name}'s memory`) : 'memory'
  return (
    <div className="rounded-lg border border-line bg-bg px-3 py-2 text-[12.5px]" data-testid="review-lessons">
      {l.busy ? (
        <span className="text-accent">Learning from your edits to the AI's drafts…</span>
      ) : l.error ? (
        <span className="text-muted">Couldn't save review lessons: {l.error}</span>
      ) : l.lessons.length ? (
        <>
          <div className="font-medium">
            Saved {l.lessons.length === 1 ? 'a review lesson' : `${l.lessons.length} review lessons`} to {where}
          </div>
          <ul className="selectable mt-1 list-disc pl-4 text-muted">
            {l.lessons.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
          <div className="mt-1 text-[11.5px] text-faint">The next AI review here follows them. Edit or remove them in the memory file.</div>
        </>
      ) : (
        <span className="text-muted">Your edits didn't add a new review lesson.</span>
      )}
    </div>
  )
}
