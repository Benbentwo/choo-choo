import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChatItem } from '@shared/types'
import { lineDiffRows, planCommentSpot, planCommentsMessage, planVersions, type PlanComment } from '@shared/plans'
import { useStore, reportError } from '../store'
import { previewBlocks, type PreviewBlock } from '../mdPreview'
import { MarkdownDiff } from './MarkdownDiff'
import { MarkdownInput } from './MarkdownInput'
import { CommentBody } from './DraftComment'
import { FindBar } from './FindBar'
import { keyLabel } from '../keys'

type Mode = 'plan' | 'edit' | 'changes'

/** Comments not yet sent, by chat, so they outlive the tab being moved, split or closed. */
const saved = new Map<string, PlanComment[]>()

/** The plan as blocks to comment on: every line unchanged, so each block draws plain. */
export function planBlocks(text: string): PreviewBlock[] {
  return previewBlocks(text.split('\n').map((t, i) => ({ kind: 'ctx' as const, text: t, oldNo: i + 1, newNo: i + 1 })))
}

/**
 * A change to the plan file worth re-reading for: a write or edit that finished, a new plan card,
 * or the chat stopping. Streamed text doesn't count, so typing in the chat doesn't re-read the file.
 */
export function planRefreshKey(items: ChatItem[] | undefined, status: string | undefined): string {
  let n = 0
  for (const x of items ?? []) if (x.kind === 'tool' && /^(Write|Edit|MultiEdit|ExitPlanMode)$/.test(x.name) && x.result !== undefined) n++
  return `${n}:${status ?? ''}`
}

/** A chat's plan as a document: the plan file live while Claude writes it, editable, and each version Claude presented. */
export function PlanView({ chatId }: { chatId: string }) {
  const chat = useStore((s) => s.chats.find((c) => c.id === chatId))
  const items = useStore((s) => s.items[chatId])
  const running = chat?.status === 'running'
  const key = planRefreshKey(items, chat?.status)
  const versions = useMemo(() => planVersions(items ?? []), [key])
  const [file, setFile] = useState<{ path: string | null; text: string | null; edited: boolean } | null>(null)
  const [mode, setMode] = useState<Mode>('plan')
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [compare, setCompare] = useState<number | 'edits' | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [comments, setCommentsState] = useState<PlanComment[]>(() => saved.get(chatId) ?? [])
  const setComments = (next: PlanComment[]) => {
    if (next.length) saved.set(chatId, next)
    else saved.delete(chatId)
    setCommentsState(next)
  }
  const [bsel, setBsel] = useState<{ a: number; b: number } | null>(null)
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)

  const load = () =>
    window.api.readPlan(chatId).then(
      (r) => setFile({ path: r.file, text: r.text, edited: r.edited }),
      () => setFile({ path: null, text: null, edited: false })
    )
  useEffect(() => {
    void load()
  }, [chatId, key])
  // Claude can't edit while the person does: leave edit mode when a turn starts.
  useEffect(() => {
    if (running && mode === 'edit') setMode('plan')
  }, [running])

  const latest = versions.at(-1)?.text ?? ''
  const current = file?.text ?? latest
  const dirty = draft !== null && draft !== current
  const planBlocksNow = useMemo(() => planBlocks(current), [current])
  // A section moves when Claude rewrites the plan, so comments find theirs by its text.
  const spotOf = (c: PlanComment) => planCommentSpot(planBlocksNow, c.quote)
  const blockOf = (c: PlanComment) => spotOf(c)?.last ?? -1
  const unplaced = comments.filter((c) => blockOf(c) < 0)
  const lo = bsel ? Math.min(bsel.a, bsel.b) : -1
  const hi = bsel ? Math.max(bsel.a, bsel.b) : -1
  useEffect(() => setBsel(null), [current])

  const pickBlock = (i: number, e: React.MouseEvent) => {
    e.preventDefault()
    if (e.shiftKey && bsel) setBsel({ a: bsel.a, b: i })
    else setBsel({ a: i, b: i })
  }
  const cancelComment = () => {
    setBsel(null)
    setNote('')
  }
  const addComment = () => {
    const picked = planBlocksNow.slice(lo, hi + 1)
    if (!picked.length || !note.trim()) return
    setComments([...comments, { id: crypto.randomUUID(), quote: picked.map((b) => b.source).join('\n\n'), start: picked[0].start, end: picked[picked.length - 1].end, text: note.trim() }])
    cancelComment()
  }
  const sendComments = async () => {
    setSending(true)
    try {
      // Line numbers as the plan reads now, in case it changed since the comment was left.
      const now = comments.map((c) => ({ ...c, ...(spotOf(c) ?? {}) }))
      await window.api.sendMessage(chatId, planCommentsMessage(now, file?.path ?? null))
      setComments([])
    } catch (e) {
      reportError(e)
    } finally {
      setSending(false)
    }
  }

  const save = async () => {
    if (draft === null) return
    setSaving(true)
    try {
      await window.api.writePlan(chatId, draft)
      await load()
      setDraft(null)
      setMode('plan')
    } catch (e) {
      reportError(e)
    } finally {
      setSaving(false)
    }
  }

  const pairs = useMemo(() => {
    const out: { label: string; value: number | 'edits'; before: string; after: string }[] = versions.slice(1).map((v, i) => ({ label: `Version ${i + 1} → ${i + 2}`, value: i + 1, before: versions[i].text, after: v.text }))
    if (file?.edited && latest) out.push({ label: 'Your edits', value: 'edits', before: latest, after: file.text ?? '' })
    return out
  }, [versions, file, latest])
  const pair = pairs.find((p) => p.value === compare) ?? pairs.at(-1)
  const blocks = useMemo(() => (pair ? previewBlocks(lineDiffRows(pair.before, pair.after)) : []), [pair])

  if (!file) return <div className="flex-1 p-6 text-faint">Loading…</div>
  const name = file.path?.split('/').pop()
  const tab = (m: Mode, label: string, disabled?: string) => (
    <button
      key={m}
      disabled={!!disabled}
      title={disabled}
      onClick={() => {
        if (m === 'edit' && draft === null) setDraft(current)
        setMode(m)
      }}
      className={`rounded px-2 py-0.5 ${mode === m ? 'bg-hover text-fg' : 'text-muted hover:text-fg'} disabled:opacity-40`}
    >
      {label}
    </button>
  )

  // Called as functions, not components, so the comment box keeps focus across renders.
  const commentBox = (c: PlanComment, moved?: string) => (
    <div key={c.id} className="my-1 mr-4 ml-[6.5rem] max-w-3xl rounded-md border border-accent/40 bg-panel px-3 py-2">
      <div className="mb-1 flex items-center gap-2 text-[12px]">
        <span className="font-medium">You</span>
        {moved && <span className="text-amber-400">{moved}</span>}
        <span className="flex-1" />
        <button className="text-faint hover:text-fg" onClick={() => setComments(comments.filter((x) => x.id !== c.id))}>
          Delete
        </button>
      </div>
      {moved && <div className="mb-1 line-clamp-2 border-l-2 border-line pl-2 text-[12px] text-faint">{c.quote}</div>}
      <CommentBody text={c.text} />
    </div>
  )
  const composer = (
    <div className="my-1 mr-4 ml-[6.5rem] max-w-3xl rounded-md border border-line bg-panel px-2 py-1.5">
      <MarkdownInput
        autoFocus
        minLines={2}
        className="text-[13px] [&_.cm-content]:!px-2 [&_.cm-content]:!pt-1.5"
        placeholder={keyLabel('Comment on this section. ⌘↵ to add it.')}
        value={note}
        onChange={(t) => setNote(t)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            addComment()
            return true
          }
          if (e.key === 'Escape') {
            cancelComment()
            return true
          }
          return false
        }}
      />
      <div className="mt-1 flex items-center gap-2 text-[12px]">
        <button className="rounded-md bg-accent px-2.5 py-0.5 font-medium text-bg hover:opacity-90 disabled:opacity-40" disabled={!note.trim()} onClick={addComment}>
          Add comment <span className="opacity-60">{keyLabel('⌘↵')}</span>
        </button>
        <button className="text-muted hover:text-fg" onClick={cancelComment}>
          Cancel
        </button>
        <span className="flex-1" />
        <span className="truncate text-faint">Comments go to Claude together when you send them.</span>
      </div>
    </div>
  )

  return (
    <div ref={box} className="selectable flex min-h-0 flex-1 flex-col overflow-auto text-[13px] [container-type:inline-size]">
      <div className="sticky top-0 left-0 z-10 flex h-[34px] w-[100cqw] shrink-0 items-center gap-2 border-b border-line bg-panel px-4 text-[12px] text-muted">
        <span className="min-w-0 flex-1 truncate font-mono" title={file.path ?? undefined}>
          {name ?? 'Plan'}
          {running && <span className="ml-2 font-sans text-amber-400">Claude is writing…</span>}
          {!running && file.edited && <span className="ml-2 font-sans text-amber-400">Edited since Claude presented it</span>}
        </span>
        {tab('plan', 'Plan')}
        {tab('edit', 'Edit', running ? 'Wait until Claude stops' : !file.path ? 'Claude hasn’t saved a plan file in this chat' : undefined)}
        {tab('changes', 'Changes', pairs.length ? undefined : 'Changes show once Claude revises the plan or you edit it')}
        {comments.length > 0 && (
          <button
            className="rounded-md bg-accent px-2 py-0.5 font-medium text-bg hover:opacity-90 disabled:opacity-40"
            disabled={running || sending}
            title={running ? 'Wait until Claude stops' : 'Send your comments to Claude and ask it to revise the plan'}
            onClick={() => void sendComments()}
          >
            {sending ? 'Sending…' : `Send ${comments.length} comment${comments.length === 1 ? '' : 's'} to Claude`}
          </button>
        )}
        <FindBar box={box} watch={current} />
      </div>

      {mode === 'edit' && draft !== null ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="mx-auto w-full max-w-3xl flex-1 px-8 py-4">
            <MarkdownInput
              value={draft}
              placeholder="The plan"
              autoFocus
              minLines={12}
              className="rounded-md border border-line bg-bg px-3 py-2"
              onChange={(t) => setDraft(t)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 's') {
                  e.preventDefault()
                  void save()
                  return true
                }
                return false
              }}
            />
          </div>
          <div className="sticky bottom-0 flex items-center gap-2 border-t border-line bg-panel px-8 py-2">
            <button className="rounded-md bg-fg px-3 py-1 font-medium text-bg hover:opacity-90 disabled:opacity-40" disabled={!dirty || saving} onClick={() => void save()}>
              {saving ? 'Saving…' : keyLabel('Save (⌘S)')}
            </button>
            <button
              className="rounded-md px-3 py-1 text-muted hover:bg-hover hover:text-fg"
              onClick={() => {
                setDraft(null)
                setMode('plan')
              }}
            >
              Cancel
            </button>
            <span className="text-[12px] text-faint">Approve and build tells Claude to read your edits first.</span>
          </div>
        </div>
      ) : mode === 'changes' && pair ? (
        <>
          {pairs.length > 1 && (
            <div className="flex flex-wrap gap-1 px-8 pt-3 text-[12px]">
              {pairs.map((p) => (
                <button key={String(p.value)} onClick={() => setCompare(p.value)} className={`rounded px-2 py-0.5 ${p === pair ? 'bg-hover text-fg' : 'text-muted hover:text-fg'}`}>
                  {p.label}
                </button>
              ))}
            </div>
          )}
          <MarkdownDiff blocks={blocks} lo={-1} hi={-1} below={() => null} />
        </>
      ) : current.trim() ? (
        <>
          {unplaced.map((c) => commentBox(c, 'The section this was on has changed.'))}
          <MarkdownDiff
            blocks={planBlocksNow}
            lo={lo}
            hi={hi}
            onPick={pickBlock}
            below={(i) => (
              <>
                {comments.filter((c) => blockOf(c) === i).map((c) => commentBox(c))}
                {bsel && i === hi && composer}
              </>
            )}
          />
        </>
      ) : (
        <div className="p-6 text-faint">{running ? 'The plan shows here as Claude writes it.' : 'No plan yet. Turn on plan mode and ask Claude for one.'}</div>
      )}
    </div>
  )
}
