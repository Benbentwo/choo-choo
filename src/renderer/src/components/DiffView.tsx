import { useEffect, useMemo, useRef, useState } from 'react'
import type { PrComment, Workspace } from '@shared/types'
import { useStore, setCodeComments, removeCodeComment, destOf, reportError, goToDraft, editCodeComment, reviewOrder, editFile, setDraftEdit, clearDraftEdit, commitDraftEdit, type CodeComment } from '../store'
import { IconBot, IconGithub, IconUp, IconX } from '../icons'
import { keyLabel } from '../keys'
import { discussDraft, findingDraft, stopDiscussing, useDraftDiscussions, useDraftReviewComments, useReview, type TaggedFinding } from '../review'
import { CommentBody, DraftEditor, DraftText, SuggestionDiff, SuggestionEditor } from './DraftComment'
import { MarkdownInput, type MarkdownInputHandle } from './MarkdownInput'
import { pairedSegs } from '../wordDiff'
import { mergeRuns, useDiffHighlight, type Run } from '../syntax'
import { clampToDiff, getMdView, isMarkdownFile, previewBlocks, saveMdView, type MdView } from '../mdPreview'
import { MdViewSwitch } from './MarkdownDiff'
import { MarkdownDiff } from './MarkdownDiff'
import { FindBar } from './FindBar'
import { ImageDiff } from './ImageDiff'
import { isImageFile, isSvgFile } from '@shared/images'
import { SinceReviewToggle } from './SinceReview'
import { useSinceReview, useViewed } from '../sinceReview'
import { usePrDiffTarget, usePrReview, sendToAgent, useWorkspaceMode } from '../prReview'
import { SEVERITY_STYLE, sendFix } from './RightTabs'
import type { ReviewFinding } from '@shared/types'
import { commentText, draftProblem, hunkTail, modeDest, replacedLines, threadPrompt, type CommentDest } from '@shared/prReview'
import { diffGaps, EXPAND_STEP, headerGaps, hunkKey, type DiffLine } from '../diffContext'

type Line = DiffLine

export function parseDiff(diff: string): Line[] {
  const out: Line[] = []
  let o = 0
  let n = 0
  let inHunk = false
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('@@')) {
      const m = raw.match(/@@ -(\d+)(?:,\d+)? \+(\d+)/)
      o = m ? Number(m[1]) : 0
      n = m ? Number(m[2]) : 0
      inHunk = true
      out.push({ kind: 'hunk', text: raw })
    } else if (!inHunk) {
      continue // file headers
    } else if (raw.startsWith('+')) {
      out.push({ kind: 'add', text: raw.slice(1), newNo: n++ })
    } else if (raw.startsWith('-')) {
      out.push({ kind: 'del', text: raw.slice(1), oldNo: o++ })
    } else if (raw.startsWith('\\')) {
      out.push({ kind: 'meta', text: raw })
    } else if (raw.length > 0 || out.length) {
      out.push({ kind: 'ctx', text: raw.slice(1), oldNo: o++, newNo: n++ })
    }
  }
  while (out.length && out[out.length - 1].kind === 'ctx' && out[out.length - 1].text === '') out.pop()
  return out
}

const NO_ROWS: Line[] = []

export const DEST_LABEL: Record<CommentDest, string> = { github: 'GitHub review', agent: 'Agent' }
const DEST_STYLE: Record<CommentDest, string> = { github: 'bg-sky-400/15 text-sky-400', agent: 'bg-violet-400/15 text-violet-400' }
const DEST_BUTTON: Record<CommentDest, string> = { github: 'bg-sky-400 text-sky-fg', agent: 'bg-violet-400 text-violet-fg' }
const other = (d: CommentDest): CommentDest => (d === 'github' ? 'agent' : 'github')

export function DestTag({ dest, label }: { dest: CommentDest; label?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 text-[11px] leading-[18px] ${DEST_STYLE[dest]}`}>
      {dest === 'github' ? <IconGithub width={11} height={11} /> : <IconBot width={11} height={11} />}
      {label ?? (dest === 'github' ? 'In your GitHub review' : 'Queued for the agent')}
    </span>
  )
}

export function DiffView({ ws, file, line }: { ws: Workspace; file: string; line?: number }) {
  const [diff, setDiff] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const stats = useStore((s) => s.stats[ws.id])
  // A file the diff deletes has nothing left to edit.
  const deleted = !!diff && /^deleted file mode /m.test(diff)
  const { findings } = useReview(ws.id)
  useDraftReviewComments(ws)
  useDraftDiscussions(ws.id)
  const mine = (findings ?? []).filter((f) => f.file === file)
  const queued = useStore((s) => s.codeComments[ws.id]) ?? []
  const draftEdits = useStore((s) => s.draftEdits[ws.id]) ?? {}
  const chats = useStore((s) => s.chats)
  const queuedHere = queued.filter((c) => c.file === file)
  // Your GitHub review's drafts in order, across files, for Previous / Next on each one.
  const reviewDrafts = reviewOrder(queued)
  const current = useStore((s) => s.currentDraft[ws.id])
  const draftNav = useStore((s) => s.draftNav)
  const review = usePrReview(ws)
  const open = review?.pr.state === 'OPEN'
  const { mode } = useWorkspaceMode(ws)
  // Reviewing: comments default to your GitHub review and the agent only advises. Follows the header's Build/Review switch.
  const theirs = open && mode === 'review'
  const fallback = modeDest(mode, review?.pr)
  const target = usePrDiffTarget(ws, open)
  const threads = open ? [...(review?.info.feedback ?? []), ...(review?.info.pending ?? [])].filter((c) => c.kind === 'inline' && c.path === file) : []
  // Selected rows (indexes into lines) for a new comment: click or drag the line numbers, shift-click to extend.
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [editing, setEditing] = useState<{ id: string; suggest?: boolean } | null>(null)
  // The AI draft whose discussion box is open.
  const [discuss, setDiscuss] = useState<string | null>(null)

  // Markdown preview: blocks picked for a comment (indexes into blocks), like sel for code lines.
  const [bsel, setBsel] = useState<{ a: number; b: number } | null>(null)
  const [view, setViewState] = useState<MdView>(getMdView)
  const setView = (v: MdView) => {
    saveMdView(v)
    setViewState(v)
    setSel(null)
    setBsel(null)
  }
  const clearSel = () => {
    setSel(null)
    setBsel(null)
  }

  useEffect(() => {
    setSel(null)
    setBsel(null)
    setEditing(null)
  }, [ws.id, file])
  useEffect(() => {
    const up = () => setDragging(false)
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [])

  // Another file: start from "Loading". The same file again (stats tick whenever the worktree is
  // re-read) reloads behind what is shown, so the view doesn't blank and lose its scroll position;
  // an unchanged diff is the same string and doesn't re-render.
  // Since your review: only what the author changed in this file since then, base-branch changes left out.
  const since = useSinceReview(ws)
  const viewed = useViewed(ws)
  const sinceOn = since.on && !!since.data
  const sinceHas = sinceOn && since.data!.files.some((f) => f.path === file)
  const sinceKey = sinceOn ? `${since.data!.from}:${since.data!.to}:${sinceHas}` : ''
  useEffect(() => setDiff(null), [ws.id, file, sinceKey])
  useEffect(() => {
    let live = true
    const load = sinceOn ? (sinceHas ? window.api.getInterdiffFile(ws.id, since.since!, file) : Promise.resolve('')) : window.api.getFileDiff(ws.id, file)
    void load.then(
      (d) => live && setDiff(d),
      (e) => live && setDiff(`error: ${e}`)
    )
    return () => {
      live = false
    }
  }, [ws.id, file, stats, sinceKey])

  // Opened at a line (from a review finding): bring that row into view once the diff is in.
  useEffect(() => {
    if (!line || diff === null) return
    box.current?.querySelector(`[data-new-line="${line}"]`)?.scrollIntoView({ block: 'center' })
  }, [line, diff, file])

  const lines = useMemo(() => (diff === null ? [] : parseDiff(diff)), [diff])
  // The words that changed within an edited line, as GitHub shades them.
  const words = useMemo(() => pairedSegs(lines), [lines])
  // Syntax colors, drawn over the green and red rows once the file's language has loaded.
  const syn = useDiffHighlight(file, lines)
  // Pre-merge syntax tokens + word-diff segments so selection/comment changes don't recompute every line.
  const lineRuns = useMemo(() => {
    if (!syn && words.size === 0) return null
    const m = new Map<number, Run[]>()
    for (let i = 0; i < lines.length; i++) {
      if (syn?.has(i) || words.has(i)) m.set(i, mergeRuns(lines[i].text, syn?.get(i), words.get(i)))
    }
    return m
  }, [lines, syn, words])

  // The rendered Markdown diff needs the whole file, so it loads its own diff with the file as context.
  // "Since your review" compares two PR commits, which this can't draw, so it shows the code diff.
  const markdown = isMarkdownFile(file)
  const preview = markdown && view === 'preview' && !sinceOn
  // The code diff can show the unchanged lines around its hunks (the arrows on hunk headers), read from
  // the same diff with the whole file as context, fetched on the first click. Not "Since your review":
  // that compares two PR commits.
  const expandable = !preview && !sinceOn && (!isImageFile(file) || isSvgFile(file))
  const [ctxWanted, setCtxWanted] = useState(false)
  // Hidden lines shown so far: above each hunk (keyed by its old start) and after the last one.
  const [shown, setShown] = useState<{ up: Record<number, number>; down: number }>({ up: {}, down: 0 })
  useEffect(() => {
    setShown({ up: {}, down: 0 })
    setCtxWanted(false)
  }, [ws.id, file, sinceKey])
  const [full, setFull] = useState<string | null>(null)
  useEffect(() => setFull(null), [ws.id, file])
  useEffect(() => {
    if (!preview && !(expandable && ctxWanted)) return
    let live = true
    void window.api.getFileDiff(ws.id, file, true).then(
      (d) => live && setFull(d),
      () => live && setFull('')
    )
    return () => {
      live = false
    }
  }, [ws.id, file, stats, preview, expandable, ctxWanted])
  // Going through the review's drafts: bring the current one into view once the diff is in.
  useEffect(() => {
    if (!current || diff === null) return
    box.current?.querySelector(`[data-draft="${current}"]`)?.scrollIntoView({ block: 'center' })
  }, [current, draftNav, diff, full, file])

  const fullRows = useMemo(() => (full === null ? [] : parseDiff(full)), [full])
  // Each new-side line's text, from the diff and, once loaded, the whole file.
  const newText = useMemo(() => {
    const m = new Map<number, string>()
    for (const l of [...fullRows, ...lines]) if (l.kind !== 'del' && l.newNo != null) m.set(l.newNo, l.text)
    return m
  }, [lines, fullRows])
  const gaps = useMemo(() => (expandable && full ? diffGaps(lines, fullRows) : null), [expandable, full, lines, fullRows])
  // Until the whole file is in, the hunk headers say how much is hidden above each hunk.
  const hdrGaps = useMemo(() => headerGaps(lines), [lines])
  const fullSyn = useDiffHighlight(file, gaps ? fullRows : NO_ROWS)
  const fullLineRuns = useMemo(() => {
    if (!fullSyn) return null
    const m = new Map<number, Run[]>()
    for (const [k, toks] of fullSyn) {
      const row = fullRows[k]
      if (row) m.set(k, mergeRuns(row.text, toks, undefined))
    }
    return m
  }, [fullRows, fullSyn])
  const findWatch = useMemo(() => [diff, full, shown], [diff, full, shown])
  const blocks = useMemo(() => previewBlocks(fullRows), [fullRows])
  // PNGs and SVGs show as pictures, before and after. An SVG's source is one click away (Code).
  const svg = isSvgFile(file)
  const [svgView, setSvgView] = useState<MdView>('preview')
  const image = isImageFile(file) && (!svg || svgView === 'preview')
  const sinceBar = <SinceReviewToggle ws={ws} className="sticky left-0 border-b border-line bg-panel px-4 py-2" />
  if (diff === null)
    return (
      <div className="flex-1">
        {sinceBar}
        <div className="p-6 text-faint">Loading diff…</div>
      </div>
    )
  if (sinceOn && !sinceHas)
    return (
      <div className="flex-1">
        {sinceBar}
        <div className="p-6 text-faint">
          No changes to this file since your review.{' '}
          <button className="text-sky-400 hover:underline" onClick={() => since.setOn(false)}>
            Show all changes
          </button>
        </div>
      </div>
    )
  const shownLines = new Set(lines.map((l) => l.newNo).filter((n): n is number => n != null))
  const unplaced = mine.filter((f) => !f.line || !shownLines.has(f.line))
  // Thread lines are the PR head's. Outdated threads point at code that's gone, and a worktree behind the
  // PR has other line numbers, so those go above the diff instead of on a line that isn't theirs.
  const placeable = threads.filter((t) => !t.outdated && (target?.headMatches ?? true))
  const threadAt = (l: Line) => placeable.filter((t) => (t.side === 'old' ? l.kind === 'del' && l.oldNo === t.line : l.kind !== 'del' && l.newNo === t.line))
  const placedThreads = new Set(lines.flatMap((l) => threadAt(l)))
  const unplacedThreads = threads.filter((t) => !placedThreads.has(t) && !t.outdated)
  const outdatedThreads = threads.filter((t) => t.outdated)
  // Where comments, threads and findings go in the Markdown preview: under the block holding their last line.
  const blockAt = (side: 'new' | 'old', n: number | undefined) => (n == null ? -1 : blocks.findIndex((b) => b.side === side && n >= b.start && n <= b.end))
  const blockFindings = (i: number) => mine.filter((f) => blockAt('new', f.line) === i)
  const blockThreads = (i: number) => placeable.filter((t) => blockAt(t.side === 'old' ? 'old' : 'new', t.line) === i)
  const blockQueued = (i: number) => queuedHere.filter((c) => blockAt(c.side, c.end) === i)
  const previewUnplaced = mine.filter((f) => blockAt('new', f.line) < 0)
  const previewUnplacedThreads = threads.filter((t) => !t.outdated && (!placeable.includes(t) || blockAt(t.side === 'old' ? 'old' : 'new', t.line) < 0))
  const previewUnplacedQueued = queuedHere.filter((c) => blockAt(c.side, c.end) < 0)
  const pickBlock = (i: number, e: React.MouseEvent) => {
    e.preventDefault()
    setSel(null)
    if (e.shiftKey && bsel && blocks[bsel.a]?.side === blocks[i]?.side) setBsel({ a: bsel.a, b: i })
    else setBsel({ a: i, b: i })
  }
  const numbered = (i: number) => lines[i] && (lines[i].kind === 'add' || lines[i].kind === 'del' || lines[i].kind === 'ctx')
  const lo = sel ? Math.min(sel.a, sel.b) : -1
  const hi = sel ? Math.max(sel.a, sel.b) : -1
  const pick = (i: number, e: React.MouseEvent) => {
    if (!numbered(i)) return
    e.preventDefault()
    setBsel(null)
    if (e.shiftKey && sel) setSel({ a: sel.a, b: i })
    else setSel({ a: i, b: i })
    setDragging(true)
  }
  const extend = (i: number) => {
    if (dragging && sel && numbered(i)) setSel({ a: sel.a, b: i })
  }
  /** The comment the selection would make, without its text. */
  const selection = (): Omit<CodeComment, 'id' | 'text'> | null => {
    if (preview) {
      if (!bsel) return null
      const first = blocks[Math.min(bsel.a, bsel.b)]
      const picked = blocks.slice(Math.min(bsel.a, bsel.b), Math.max(bsel.a, bsel.b) + 1).filter((b) => b && b.side === first?.side)
      if (!picked.length) return null
      const code = picked
        .flatMap((b) => b.rows)
        .map((i) => fullRows[i])
        .map((l) => `${l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '} ${l.text}`)
        .join('\n')
      return { file, start: Math.min(...picked.map((b) => b.start)), end: Math.max(...picked.map((b) => b.end)), side: first.side, code }
    }
    if (!sel) return null
    const picked = lines.slice(lo, hi + 1).filter((l) => l.kind !== 'hunk' && l.kind !== 'meta')
    const side: CodeComment['side'] = picked.every((l) => l.kind === 'del') ? 'old' : 'new'
    const nums = picked.map((l) => (side === 'old' ? l.oldNo : l.kind === 'del' ? undefined : l.newNo)).filter((n): n is number => n != null)
    if (!nums.length) return null
    const code = picked.map((l) => `${l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '} ${l.text}`).join('\n')
    return { file, start: Math.min(...nums), end: Math.max(...nums), side, code }
  }
  const pending = selection()
  // A Markdown block can be longer than the part of it in the PR's diff; GitHub only takes the lines that are.
  const ghPending = pending && preview ? { ...pending, ...clampToDiff(pending.start, pending.end, target?.lines[file]?.[pending.side]) } : pending
  const githubProblem =
    pending && sinceOn && pending.side === 'old'
      ? 'Removed lines here are against your last review, not the PR. Switch to All changes to comment on them.'
      : ghPending && open
        ? draftProblem({ ...ghPending, text: '' }, target)
        : open
          ? null
          : 'This workspace has no open PR.'
  /** Lines start..end of the new file, or undefined when some aren't loaded. */
  const rangeText = (start: number, end: number): string[] | undefined => {
    if (start < 1 || end < start) return undefined
    const out: string[] = []
    for (let n = start; n <= end; n++) {
      const t = newText.get(n)
      if (t === undefined) return undefined
      out.push(t)
    }
    return out
  }
  /** The lines a draft's suggestion replaces. AI drafts don't keep their code, so it's read from the diff. */
  const draftLines = (c: CodeComment) => (c.side === 'new' ? (rangeText(c.start, c.end) ?? (replacedLines(c.code).length ? replacedLines(c.code) : undefined)) : undefined)
  const addComment = (to: CommentDest, text: string) => {
    if (!pending || !text) return
    if (to === 'github' && githubProblem) return
    setCodeComments(ws.id, (list) => [...list, { id: crypto.randomUUID(), ...(to === 'github' && ghPending ? ghPending : pending), text, dest: to, commit: target?.head }])
    clearSel()
  }
  const addFinding = (f: ReviewFinding) => {
    if (!f.line) return
    const l = lines.find((x) => x.kind !== 'del' && x.newNo === f.line)
    setCodeComments(ws.id, (list) => [...list, findingDraft(f, { code: l ? `${l.kind === 'add' ? '+' : ' '} ${l.text}` : '', commit: target?.head })])
  }
  /** The lines a finding's suggestion replaces, when they're in this diff. */
  const findingLines = (f: TaggedFinding) => (f.line ? rangeText(f.startLine && f.startLine < f.line ? f.startLine : f.line, f.line) : undefined)
  const findingAdded = (f: ReviewFinding) => queuedHere.some((c) => c.fromFinding && c.start === f.line && c.text.startsWith(f.message))
  /** Pre-indexed findings, threads and queued comments by side+line so the diff table avoids O(N*M) scans. */
  const findingsByNew = new Map<number, TaggedFinding[]>()
  for (const f of mine) {
    if (f.line != null) {
      const list = findingsByNew.get(f.line)
      if (list) list.push(f)
      else findingsByNew.set(f.line, [f])
    }
  }
  const threadsByKey = new Map<string, PrComment[]>()
  for (const t of placeable) {
    if (t.line == null) continue
    const k = `${t.side === 'old' ? 'old' : 'new'}:${t.line}`
    const list = threadsByKey.get(k)
    if (list) list.push(t)
    else threadsByKey.set(k, [t])
  }
  const queuedByKey = new Map<string, CodeComment[]>()
  for (const c of queuedHere) {
    const k = `${c.side}:${c.end}`
    const list = queuedByKey.get(k)
    if (list) list.push(c)
    else queuedByKey.set(k, [c])
  }
  const threadAtRow = (l: Line) => (l.kind === 'del' ? (l.oldNo != null ? threadsByKey.get(`old:${l.oldNo}`) : undefined) : l.newNo != null ? threadsByKey.get(`new:${l.newNo}`) : undefined) ?? []
  const queuedAt = (l: Line) => (l.kind === 'del' ? (l.oldNo != null ? queuedByKey.get(`old:${l.oldNo}`) : undefined) : l.newNo != null ? queuedByKey.get(`new:${l.newNo}`) : undefined) ?? []
  // Drafts with no row in the code diff (whole-file, or lines the diff doesn't show) go above it, so none is hidden.
  const placedQueued = new Set(lines.flatMap((l) => queuedAt(l)))
  const unplacedQueued = queuedHere.filter((c) => !placedQueued.has(c))
  const btn = 'rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-fg disabled:opacity-40'
  const Comment = ({ f }: { f: TaggedFinding }) => {
    const problem = f.line ? draftProblem({ file, start: f.startLine && f.startLine < f.line ? f.startLine : f.line, end: f.line, side: 'new', text: '' }, target) : 'This finding has no line.'
    const added = findingAdded(f)
    const toReview = (
      <button className={theirs ? `rounded-md px-2 py-0.5 text-[12px] font-medium disabled:opacity-40 ${DEST_BUTTON.github}` : btn} disabled={!!problem || added} title={problem ?? 'Add this finding to your GitHub review as a draft you can edit'} onClick={() => addFinding(f)}>
        {added ? 'In your review' : theirs ? 'Add to my review' : 'Add to GitHub review'}
      </button>
    )
    return (
      <div className="sticky left-0 my-1 mr-4 ml-[6.5rem] w-[calc(100cqw-7.5rem)] max-w-3xl rounded-md border border-line bg-panel px-3 py-2 font-sans">
        <div className="flex items-center gap-2">
          <span className={`text-[11px] font-medium uppercase ${SEVERITY_STYLE[f.severity]}`}>{f.severity}</span>
          <span className="text-[11px] text-faint">{f.source === 'claude' ? '/code-review' : 'Reviewer agent'}</span>
          <span className="flex-1" />
          {open && toReview}
          {!theirs && (
            <button className={`rounded-md px-2 py-0.5 text-[12px] font-medium ${DEST_BUTTON.agent}`} onClick={() => void sendFix(ws, f)}>
              Fix
            </button>
          )}
        </div>
        <CommentBody text={f.message} />
        {f.fix && !f.suggestion && <CommentBody className="mt-1 text-muted" text={f.fix} />}
        {f.suggestion && <SuggestionDiff code={f.suggestion} original={findingLines(f)} />}
      </div>
    )
  }
  // Called as a function, not <Queued />, so the edit box keeps focus across renders.
  const queuedBox = (c: CodeComment) => {
    const d = destOf(c)
    const problem = d === 'agent' ? draftProblem(c, target) : null
    const isEditing = editing?.id === c.id
    const hasUnsaved = c.id in draftEdits
    const unsavedText = hasUnsaved ? draftEdits[c.id] : undefined
    const displayText = hasUnsaved ? unsavedText! : c.text
    const original = draftLines(c)
    const hasSuggestion = /```suggestion/.test(displayText)
    const at = d === 'github' ? reviewDrafts.findIndex((x) => x.id === c.id) : -1
    const prev = at > 0 ? reviewDrafts[at - 1] : undefined
    const next = at >= 0 ? reviewDrafts[at + 1] : undefined
    const isCurrent = current === c.id
    const reviewChatBusy = !!c.reviewChat && !c.discussing && chats.some((ch) => ch.id === c.reviewChat && ch.status === 'running')
    const nav = 'text-[12px] text-faint hover:text-fg disabled:opacity-40 disabled:hover:text-faint'
    // Moving to another draft while editing saves any valid in-progress edit first so it isn't lost.
    const navTo = (go: () => void) => {
      if (isEditing || hasUnsaved) {
        if (!commitDraftEdit(ws.id, c.id)) {
          reportError(new Error('Finish or cancel your blank edit on this comment first.'))
          return
        }
        if (isEditing) setEditing(null)
      }
      go()
    }
    const openDiscuss = () => {
      if (discuss === c.id) return setDiscuss(null)
      if (isEditing || hasUnsaved) {
        if (!commitDraftEdit(ws.id, c.id)) {
          reportError(new Error('Finish or cancel your blank edit before discussing this comment.'))
          return
        }
        if (isEditing) setEditing(null)
      }
      setDiscuss(c.id)
    }
    return (
      <div
        data-draft={c.id}
        className={`sticky left-0 my-1 mr-4 ml-[6.5rem] w-[calc(100cqw-7.5rem)] max-w-3xl rounded-md border bg-panel px-3 py-2 font-sans ${isCurrent ? 'border-sky-400 ring-1 ring-sky-400/40' : 'border-accent/40'}`}
      >
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[12px] font-medium">{c.reviewChat ? (c.edited ? 'You, from AI draft' : 'AI draft') : 'You'}</span>
          {c.severity && <span className={`text-[10.5px] font-medium uppercase ${SEVERITY_STYLE[c.severity]}`}>{c.severity}</span>}
          <DestTag dest={d} label={d === 'github' ? 'Pending in your GitHub review' : undefined} />
          {hasUnsaved && !isEditing && (
            <span className="rounded bg-amber-400/15 px-1.5 text-[10.5px] font-medium text-amber-400" title="Your edits are kept here and will be saved on submit">
              unsaved edit
            </span>
          )}
          {c.stale && (
            <span className="text-[11px] text-amber-400" title="New commits changed the lines this comment is on. Check it still applies.">
              code changed
            </span>
          )}
          <span className="flex-1" />
          {c.stale && (
            <button className="text-[12px] text-amber-400 hover:text-fg" title="It still applies: post it on these lines" onClick={() => setCodeComments(ws.id, (list) => list.map((x) => (x.id === c.id ? { ...x, stale: false } : x)))}>
              Keep
            </button>
          )}
          {hasUnsaved && !isEditing && (
            <>
              <button
                className="text-[12px] font-medium text-amber-400 hover:text-fg disabled:opacity-40"
                disabled={!unsavedText?.trim()}
                onClick={() => commitDraftEdit(ws.id, c.id)}
              >
                Save edit
              </button>
              <button className="text-[12px] text-faint hover:text-fg" onClick={() => clearDraftEdit(ws.id, c.id)}>
                Revert
              </button>
            </>
          )}
          {!isEditing && c.side === 'new' && !hasSuggestion && d === 'github' && (
            <button className="text-[12px] text-faint hover:text-fg" title="Edit these lines into a GitHub suggested change" onClick={() => setEditing({ id: c.id, suggest: true })}>
              Suggest change
            </button>
          )}
          {c.reviewChat && (
            <button
              className="text-[12px] text-faint hover:text-fg"
              title="Talk this comment over with the review agent that wrote it. It can rewrite the comment, and your points feed the project's review lessons."
              onClick={openDiscuss}
            >
              Discuss
            </button>
          )}
          {!isEditing && (
            <button className="text-[12px] text-faint hover:text-fg" onClick={() => setEditing({ id: c.id })}>
              Edit
            </button>
          )}
          <button
            className="text-[12px] text-faint hover:text-fg disabled:opacity-40"
            disabled={!!problem || (d === 'agent' && !open)}
            title={problem ?? undefined}
            onClick={() => setCodeComments(ws.id, (list) => list.map((x) => (x.id === c.id ? { ...x, dest: other(d) } : x)))}
          >
            Move to {d === 'github' ? 'agent' : 'GitHub review'}
          </button>
          <button title="Remove comment" className="text-faint hover:text-fg" onClick={() => removeCodeComment(ws.id, c.id)}>
            <IconX width={11} height={11} />
          </button>
        </div>
        {isEditing ? (
          <DraftEditor
            text={c.text}
            draftValue={unsavedText}
            aiText={c.aiText}
            lines={c.start === c.end ? `line ${c.start}` : `lines ${c.start}-${c.end}`}
            original={original}
            suggest={editing?.suggest}
            onChange={(t) => setDraftEdit(ws.id, c.id, t)}
            onCancel={() => {
              clearDraftEdit(ws.id, c.id)
              setEditing(null)
            }}
            onSave={(text) => {
              editCodeComment(ws.id, c.id, text)
              setEditing(null)
            }}
          />
        ) : (
          <DraftText text={displayText || c.text} original={original} />
        )}
        {(c.discussion?.length || discuss === c.id || c.discussing) && (
          <div className="mt-2 flex flex-col gap-1.5 border-t border-line pt-2" data-testid="draft-discussion">
            {(c.discussion ?? []).map((t, i) => (
              <div key={i} className={`border-l-2 pl-2 ${t.who === 'agent' ? 'border-violet-400/60' : 'border-line'}`}>
                <span className="text-[11px] font-medium text-muted">{t.who === 'agent' ? 'Review agent' : 'You'}</span>
                <CommentBody text={t.text} />
              </div>
            ))}
            {c.discussing && (
              <div className="flex items-center gap-2 text-[12px] text-faint">
                The review agent is answering…
                <button className="hover:text-fg" onClick={() => stopDiscussing(ws.id, c.id)}>
                  Stop waiting
                </button>
              </div>
            )}
            {discuss === c.id && !c.discussing && (
              <DiffDiscussBox
                busy={reviewChatBusy}
                onClose={() => setDiscuss(null)}
                onSend={(text) => void discussDraft(ws.id, c, text, original).catch(reportError)}
              />
            )}
          </div>
        )}
        {at >= 0 && (
          <div className="mt-1.5 flex items-center gap-3 border-t border-line/60 pt-1.5" data-testid="draft-nav">
            <span className="text-[11.5px] text-faint">
              Draft {at + 1} of {reviewDrafts.length}
            </span>
            <span className="flex-1" />
            <button className={nav} disabled={!prev} onClick={() => prev && navTo(() => goToDraft(ws.id, prev))}>
              ‹ Previous
            </button>
            {next ? (
              <button className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-fg" onClick={() => navTo(() => goToDraft(ws.id, next))}>
                Next ›
              </button>
            ) : (
              <button className="rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-fg" title="The last draft: summary and Submit are in the Review tab" onClick={() => navTo(() => useStore.getState().set({ rightTab: 'review' }))}>
                Ready to submit ›
              </button>
            )}
          </div>
        )}
      </div>
    )
  }
  const row = (key: string, child: React.ReactNode) => (
    <tr key={key}>
      <td colSpan={4}>{child}</td>
    </tr>
  )
  /** An unchanged line from outside the diff's hunks, shown by an expand arrow. */
  const contextRow = (k: number) => {
    const l = fullRows[k]
    const runs = fullLineRuns?.get(k)
    return (
      <tr key={`x${k}`} data-new-line={l.newNo}>
        <td className="w-12 pr-2 text-right text-faint select-none">{l.oldNo}</td>
        <td className="w-12 pr-2 text-right text-faint select-none">{l.newNo}</td>
        <td className="w-4 select-none" />
        <td data-find className="pr-4 whitespace-pre">
          {runs ? runs.map((r, j) => (r.cls ? <span key={j} className={r.cls}>{r.text}</span> : r.text)) : l.text}
        </td>
      </tr>
    )
  }
  const composerKey = sel ? `sel:${sel.a}:${sel.b}` : bsel ? `bsel:${bsel.a}:${bsel.b}` : 'none'
  const composer = (
    <DiffCommentComposer
      key={composerKey}
      fallback={fallback}
      pending={pending}
      ghPending={ghPending}
      githubProblem={githubProblem}
      theirs={theirs}
      btn={btn}
      rangeText={rangeText}
      onSubmit={addComment}
      onCancel={clearSel}
    />
  )
  return (
    <div ref={box} className={`selectable flex-1 font-mono text-[12px] leading-[20px] [container-type:inline-size] ${preview ? 'overflow-x-hidden overflow-y-auto' : 'overflow-auto'}`}>
      <div className="sticky top-0 left-0 z-10 flex h-[34px] w-[100cqw] items-center gap-3 border-b border-line bg-panel px-4 text-muted">
        <span className="min-w-0 flex-1 truncate">{file}</span>
        {viewed && (
          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 font-sans text-[12px]" title="GitHub's Viewed tick for this file. GitHub clears it when the file changes.">
            <input type="checkbox" checked={viewed.isViewed(file)} onChange={() => void viewed.toggle(file).catch(reportError)} />
            Viewed
          </label>
        )}
        {markdown && (
          <MdViewSwitch
            preview={preview}
            onChange={setView}
            previewDisabled={sinceOn ? 'The preview shows all changes. Switch Since your review off to see it.' : undefined}
          />
        )}
        {svg && (
          <MdViewSwitch
            preview={image}
            onChange={setSvgView}
            titles={{ preview: 'The image before and after. Click one to open it full size.', code: 'The SVG source, line by line' }}
          />
        )}
        {!image && <FindBar box={box} watch={preview ? full : findWatch} />}
        {!image && !deleted && (
          <button
            data-testid="diff-edit"
            className="shrink-0 rounded border border-line px-2 py-0.5 font-sans text-[12px] text-fg hover:bg-hover"
            onClick={() => editFile(ws.id, file)}
            title="Open this file in a tab and edit it. Edits save on their own."
          >
            Edit
          </button>
        )}
      </div>
      <SinceReviewToggle ws={ws} className="sticky left-0 w-[100cqw] border-b border-line bg-panel px-4 py-2" />
      {image && <ImageDiff ws={ws} file={file} stats={stats} />}
      {!image && !preview && lines.length === 0 && <div className="p-6 font-sans text-faint">No textual changes (binary or empty file).</div>}
      {(preview ? previewUnplaced : unplaced).map((f, i) => (
        <Comment key={`u${i}`} f={f} />
      ))}
      {review && (preview ? previewUnplacedThreads : unplacedThreads).map((t) => <Thread key={t.id} ws={ws} c={t} pr={review.pr} theirs={theirs} />)}
      {preview && previewUnplacedQueued.map((c) => <div key={c.id}>{queuedBox(c)}</div>)}
      {!preview && !image && unplacedQueued.map((c) => <div key={c.id}>{queuedBox(c)}</div>)}
      {review && outdatedThreads.length > 0 && (
        <details className="mx-4 my-1 font-sans">
          <summary className="cursor-pointer text-[12px] text-faint hover:text-fg">
            {outdatedThreads.length} outdated thread{outdatedThreads.length === 1 ? '' : 's'}: the code {outdatedThreads.length === 1 ? 'it was' : 'they were'} on has changed
          </summary>
          {outdatedThreads.map((t) => (
            <Thread key={t.id} ws={ws} c={t} pr={review.pr} theirs={theirs} />
          ))}
        </details>
      )}
      {preview && full === null && <div className="p-6 font-sans text-faint">Loading preview…</div>}
      {preview && full !== null && (
        <MarkdownDiff
          blocks={blocks}
          lo={bsel ? Math.min(bsel.a, bsel.b) : -1}
          hi={bsel ? Math.max(bsel.a, bsel.b) : -1}
          onPick={pickBlock}
          below={(i) => (
            <>
              {blockFindings(i).map((f, j) => (
                <Comment key={`c${j}`} f={f} />
              ))}
              {review && blockThreads(i).map((t) => <Thread key={t.id} ws={ws} c={t} pr={review.pr} theirs={theirs} />)}
              {blockQueued(i).map((c) => (
                <div key={c.id}>{queuedBox(c)}</div>
              ))}
              {bsel && i === Math.max(bsel.a, bsel.b) && composer}
            </>
          )}
        />
      )}
      {!image && !preview && <table className="w-full border-collapse">
        <tbody>
          {lines.flatMap((l, i) => {
            const hunk = l.kind === 'hunk'
            const key = hunk ? hunkKey(l.text) : 0
            const gap = hunk && gaps ? (gaps.above.get(i) ?? []) : []
            const size = !hunk ? 0 : gaps ? gap.length : (hdrGaps.get(i) ?? 0)
            const revealed = gaps ? Math.min(shown.up[key] ?? 0, size) : 0
            const hidden = size - revealed
            return [
            // A hunk header with nothing left hidden above it is dropped, so the code reads on.
            ...(hunk && size > 0 && hidden === 0 ? [] : [<tr
              key={i}
              data-new-line={l.kind !== 'del' ? (l.newNo ?? undefined) : undefined}
              onMouseEnter={() => extend(i)}
              className={
                i >= lo && i <= hi
                  ? 'bg-accent/20'
                  : l.kind === 'add' ? 'bg-add/10' : l.kind === 'del' ? 'bg-del/10' : l.kind === 'hunk' ? 'bg-raised text-faint' : ''
              }
            >
              {hidden > 0 ? (
                <td className="w-12 pr-2 text-right select-none">
                  <ExpandButton dir="up" hidden={hidden} onClick={() => {
                      setCtxWanted(true)
                      setShown((s) => ({ ...s, up: { ...s.up, [key]: revealed + EXPAND_STEP } }))
                    }} />
                </td>
              ) : (
                <td className={`w-12 pr-2 text-right text-faint select-none ${numbered(i) ? 'cursor-pointer hover:text-fg' : ''}`} onMouseDown={(e) => pick(i, e)} title={numbered(i) ? 'Comment on this line. Drag or shift-click for several.' : undefined}>
                  {l.oldNo ?? ''}
                </td>
              )}
              <td className={`w-12 pr-2 text-right text-faint select-none ${numbered(i) ? 'cursor-pointer hover:text-fg' : ''}`} onMouseDown={(e) => pick(i, e)} title={numbered(i) ? 'Comment on this line. Drag or shift-click for several.' : undefined}>
                {l.newNo ?? ''}
              </td>
              <td className={`w-4 select-none ${l.kind === 'add' ? 'text-add' : l.kind === 'del' ? 'text-del' : 'text-faint'}`}>
                {l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ''}
              </td>
              <td data-find className="pr-4 whitespace-pre">
                {lineRuns?.has(i)
                  ? lineRuns.get(i)!.map((r, k) =>
                      r.cls || r.changed ? (
                        <span key={k} className={`${r.cls ?? ''} ${r.changed ? `rounded-[3px] ${l.kind === 'add' ? 'bg-add/35' : 'bg-del/35'}` : ''}`}>
                          {r.text}
                        </span>
                      ) : (
                        r.text
                      )
                    )
                  : l.text}
              </td>
            </tr>]),
            ...gap.slice(hidden).map((k) => contextRow(k)),
            ...(l.newNo != null && l.kind !== 'del' ? (findingsByNew.get(l.newNo) ?? []).map((f, j) => row(`c${i}-${j}`, <Comment f={f} />)) : []),
            ...(review ? threadAtRow(l).map((t) => row(`t${t.id}`, <Thread ws={ws} c={t} pr={review.pr} theirs={theirs} />)) : []),
            ...queuedAt(l).map((c) => row(`q${c.id}`, queuedBox(c))),
            ...(sel && i === hi && !dragging ? [row('new-comment', composer)] : [])
            ]
          })}
          {gaps && gaps.below.slice(0, shown.down).map((k) => contextRow(k))}
          {/* Before the whole file is in, it isn't known whether anything follows the last hunk. */}
          {expandable && lines.some((l) => l.kind === 'hunk') && (gaps ? gaps.below.length > shown.down : !(ctxWanted && full !== null)) && (
            <tr className="bg-raised text-faint">
              <td className="w-12 pr-2 text-right select-none">
                <ExpandButton
                  dir="down"
                  hidden={gaps ? gaps.below.length - shown.down : undefined}
                  onClick={() => {
                    setCtxWanted(true)
                    setShown((s) => ({ ...s, down: (gaps ? s.down : 0) + EXPAND_STEP }))
                  }}
                />
              </td>
              <td colSpan={3} />
            </tr>
          )}
        </tbody>
      </table>}
    </div>
  )
}

/** Inline comment box for selected diff lines/blocks; keeps draft typing state isolated from the diff table. */
function DiffCommentComposer({
  fallback,
  pending,
  ghPending,
  githubProblem,
  theirs,
  btn,
  rangeText,
  onSubmit,
  onCancel
}: {
  fallback: CommentDest
  pending: Omit<CodeComment, 'id' | 'text'> | null
  ghPending: Omit<CodeComment, 'id' | 'text'> | null
  githubProblem: string | null
  theirs: boolean
  btn: string
  rangeText: (start: number, end: number) => string[] | undefined
  onSubmit: (dest: CommentDest, text: string) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState('')
  const [dest, setDest] = useState<CommentDest>(fallback)
  const [sugg, setSugg] = useState<string | null>(null)
  const input = useRef<MarkdownInputHandle>(null)
  useEffect(() => setDest(fallback), [fallback])

  const shownPending = dest === 'github' ? ghPending : pending
  const suggestFrom = shownPending && shownPending.side === 'new' ? (rangeText(shownPending.start, shownPending.end) ?? []) : []
  const canSuggest = suggestFrom.length > 0 && sugg === null
  const insertSuggestion = () => {
    if (canSuggest) setSugg(suggestFrom.join('\n'))
  }
  const hasText = !!commentText(draft, sugg)
  const submit = (to: CommentDest) => {
    const text = commentText(draft, sugg)
    if (!text) return
    onSubmit(to, text)
  }

  return (
    <div className="sticky left-0 my-1 mr-4 ml-[6.5rem] w-[calc(100cqw-7.5rem)] max-w-3xl rounded-md border border-accent bg-panel font-sans">
      <div className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-[12px] text-muted">
        <span>
          Comment on {shownPending ? (shownPending.start === shownPending.end ? `line ${shownPending.start}` : `lines ${shownPending.start}–${shownPending.end}`) : 'these lines'}
        </span>
        <span className="flex-1" />
        <span className="text-faint">Send to</span>
        <span className="flex overflow-hidden rounded-md border border-line">
          {(['github', 'agent'] as const).map((d) => (
            <button
              key={d}
              disabled={d === 'github' && !!githubProblem}
              title={d === 'github' ? (githubProblem ?? 'Add to your GitHub review, posted when you submit it') : 'Queue for the agent, sent with your next chat message'}
              className={`flex items-center gap-1 px-2 py-0.5 disabled:opacity-40 ${dest === d ? DEST_STYLE[d] : 'hover:bg-hover'}`}
              onClick={() => setDest(d)}
            >
              {d === 'github' ? <IconGithub width={11} height={11} /> : <IconBot width={11} height={11} />}
              {DEST_LABEL[d]}
            </button>
          ))}
        </span>
      </div>
      <div className="p-2">
        <div className="overflow-hidden rounded border border-line bg-bg focus-within:border-accent/60">
          <div className="flex items-center gap-1 border-b border-line px-1.5 py-0.5 text-[12px]">
            <button
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-muted hover:bg-hover hover:text-fg disabled:opacity-40"
              disabled={!canSuggest}
              title={canSuggest ? keyLabel('Edit these lines in place to suggest a change, as a GitHub suggestion (⌘G)') : sugg !== null ? 'Editing the suggestion below' : 'Suggestions replace lines on the new side. Pick added or unchanged lines.'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={insertSuggestion}
            >
              <span className="font-mono text-[11px]">±</span> Suggest change
            </button>
            <span className="flex-1" />
            <span className="text-[11px] text-faint">{keyLabel('Markdown · ⌘B bold · ⌘E code')}</span>
          </div>
          <MarkdownInput
            ref={input}
            autoFocus
            minLines={2}
            testId="diff-comment-input"
            className="text-[13px] [&_.cm-content]:!px-2 [&_.cm-content]:!pt-1.5"
            placeholder={keyLabel(dest === 'github' ? 'Comment for the PR author. Markdown works. ⌘↵ to add to your review.' : 'Comment for the agent. ⌘↵ to queue it.')}
            value={draft}
            onChange={(t) => setDraft(t)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                submit(e.shiftKey ? other(dest) : dest)
                return true
              }
              if (e.key.toLowerCase() === 'g' && (e.metaKey || e.ctrlKey) && !e.shiftKey) {
                e.preventDefault()
                insertSuggestion()
                return true
              }
              if (e.key === 'Escape') {
                onCancel()
                return true
              }
            }}
          />
        </div>
        {sugg !== null && (
          <div
            className="mt-1.5"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                submit(e.shiftKey ? other(dest) : dest)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setSugg(null)
                requestAnimationFrame(() => input.current?.focus())
              }
            }}
          >
            <SuggestionEditor autoFocus value={sugg} onChange={setSugg} original={suggestFrom} onRemove={() => setSugg(null)} />
          </div>
        )}
        <div className="mt-1 flex items-center gap-2 text-[12px]">
          {[dest, other(dest)].map((d, i) => (
            <button
              key={d}
              disabled={!hasText || (d === 'github' && !!githubProblem)}
              title={d === 'github' ? (githubProblem ?? undefined) : undefined}
              className={i === 0 ? `rounded-md px-2.5 py-0.5 font-medium disabled:opacity-40 ${DEST_BUTTON[d]}` : btn}
              onClick={() => submit(d)}
            >
              {d === 'github' ? 'Add to review' : 'Queue for agent'} <span className="opacity-60">{keyLabel(i === 0 ? '⌘↵' : '⌘⇧↵')}</span>
            </button>
          ))}
          <button className="text-muted hover:text-fg" onClick={onCancel}>
            Cancel
          </button>
          <span className="flex-1" />
          <span className="truncate text-faint">
            {dest === 'github' && githubProblem ? githubProblem : theirs ? 'Default here: GitHub, since you are reviewing' : 'Default here: the agent, since you are building'}
          </span>
        </div>
      </div>
    </div>
  )
}

/** Keeps draft-discussion typing state isolated from the diff table. */
function DiffDiscussBox({ busy, onClose, onSend }: { busy?: boolean; onClose: () => void; onSend: (text: string) => void }) {
  const [note, setNote] = useState('')
  const send = () => {
    if (!note.trim() || busy) return
    onSend(note)
    setNote('')
  }
  return (
    <div>
      <textarea
        autoFocus
        rows={2}
        className="w-full resize-y rounded border border-line bg-bg px-2 py-1 outline-none placeholder:text-faint"
        placeholder={keyLabel('Push back, ask why, or say how to change it. ⌘↵ to send.')}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            send()
          } else if (e.key === 'Escape') onClose()
        }}
      />
      <div className="flex items-center justify-end gap-2 text-[12px]">
        {busy && <span className="mr-auto text-[11.5px] text-warn">Review agent is busy answering another note…</span>}
        <button className="text-muted hover:text-fg" onClick={onClose}>
          Close
        </button>
        <button className={`rounded-md px-2 py-0.5 font-medium disabled:opacity-40 ${DEST_BUTTON.agent}`} disabled={!note.trim() || busy} onClick={send}>
          Send
        </button>
      </div>
    </div>
  )
}

/**
 * A review thread from GitHub, shown on its line with Reply, Resolve and Ask agent. An unsubmitted comment
 * from the viewer's pending review on github.com gets Edit and Delete instead.
 */
function Thread({ ws, c, pr, theirs }: { ws: Workspace; c: PrComment; pr: { number: number; url: string }; theirs: boolean }) {
  const [reply, setReply] = useState<string | null>(null)
  // A suggested change in the reply, edited from the thread's lines; null: none.
  const [rsugg, setRsugg] = useState<string | null>(null)
  const [edit, setEdit] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const btn = 'rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-fg disabled:opacity-40'
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      reportError(e)
    } finally {
      setBusy(false)
    }
  }
  const sendReply = () =>
    run(async () => {
      const body = commentText(reply ?? '', rsugg)
      if (!c.threadId || !body) return
      await window.api.replyToPrThread(ws.id, c.threadId, body)
      setReply(null)
      setRsugg(null)
    })
  const saveEdit = () =>
    run(async () => {
      if (!edit?.trim()) return
      await window.api.editPrComment(ws.id, c.id, edit.trim())
      setEdit(null)
    })
  const remove = () => {
    if (confirm('Delete this unsubmitted comment from your pending GitHub review?')) void run(() => window.api.deletePrComment(ws.id, c.id))
  }
  // The lines a ```suggestion in this thread replaces: the end of its diff hunk.
  const original = c.side === 'old' || !c.line ? undefined : hunkTail(c.diffHunk, c.startLine && c.startLine < c.line ? c.line - c.startLine + 1 : 1)
  return (
    <div className="sticky left-0 my-1 mr-4 ml-[6.5rem] w-[calc(100cqw-7.5rem)] max-w-3xl rounded-md border border-line bg-panel px-3 py-2 font-sans">
      <div className="mb-1 flex items-center gap-2">
        <span className="text-[12px] font-medium">{c.author}</span>
        <DestTag dest="github" label={c.pending ? 'Unsubmitted on github.com' : 'GitHub thread'} />
        {c.outdated && <span className="text-[11px] text-faint">outdated</span>}
        <span className="flex-1" />
        <button className="text-[12px] text-faint hover:text-fg" onClick={() => void window.api.openExternal(c.url)}>
          Open on GitHub
        </button>
      </div>
      {c.outdated && c.diffHunk && (
        <pre className="mb-1.5 overflow-x-auto rounded border border-line/60 bg-bg px-2 py-1 font-mono text-[11px] leading-[16px] text-faint" title="The code when this was written">
          {c.diffHunk.split('\n').slice(-4).join('\n')}
        </pre>
      )}
      {edit === null && <CommentBody text={c.body} original={original} />}
      {(c.replies ?? []).map((r, i) => (
        <div key={i} className="mt-1.5 border-l-2 border-line pl-2">
          <span className="text-[12px] font-medium">{r.author}</span>
          <CommentBody text={r.body} original={original} />
        </div>
      ))}
      {edit !== null ? (
        <div className="mt-1">
          <textarea
            autoFocus
            rows={4}
            className="w-full resize-y rounded border border-line bg-bg px-2 py-1 outline-none"
            value={edit}
            onChange={(e) => setEdit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEdit(null)
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void saveEdit()
            }}
          />
          <div className="flex justify-end gap-2 text-[12px]">
            <button className="text-muted hover:text-fg" onClick={() => setEdit(null)}>
              Cancel
            </button>
            <button className={`rounded-md px-2 py-0.5 font-medium disabled:opacity-40 ${DEST_BUTTON.github}`} disabled={busy || !edit.trim() || edit.trim() === c.body} onClick={() => void saveEdit()}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      ) : c.pending ? (
        <div className="mt-2 flex gap-2">
          <button className={btn} disabled={busy} onClick={() => setEdit(c.body)}>
            Edit
          </button>
          <button className={btn} disabled={busy} onClick={remove}>
            {busy ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      ) : reply !== null ? (
        <div
          className="mt-2"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setReply(null)
              setRsugg(null)
            }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void sendReply()
          }}
        >
          <textarea
            autoFocus
            rows={2}
            className="w-full resize-none rounded border border-line bg-bg px-2 py-1 outline-none placeholder:text-faint"
            placeholder={keyLabel('Reply on GitHub. ⌘↵ to post.')}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
          {rsugg !== null && <SuggestionEditor value={rsugg} onChange={setRsugg} original={original} onRemove={() => setRsugg(null)} />}
          <div className="mt-1 flex justify-end gap-2 text-[12px]">
            {rsugg === null && original && original.length > 0 && (
              <button className="mr-auto text-muted hover:text-fg" title="Reply with a GitHub suggested change to the thread's lines, edited in place" onClick={() => setRsugg(original.join('\n'))}>
                <span className="font-mono text-[11px]">±</span> Suggest change
              </button>
            )}
            <button
              className="text-muted hover:text-fg"
              onClick={() => {
                setReply(null)
                setRsugg(null)
              }}
            >
              Cancel
            </button>
            <button className={`rounded-md px-2 py-0.5 font-medium disabled:opacity-40 ${DEST_BUTTON.github}`} disabled={busy || !commentText(reply, rsugg)} onClick={() => void sendReply()}>
              {busy ? 'Posting…' : 'Reply'}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2 flex gap-2">
          <button className={btn} disabled={!c.threadId} onClick={() => setReply('')}>
            Reply
          </button>
          {original && original.length > 0 && !c.outdated && (
            <button
              className={btn}
              disabled={!c.threadId}
              title="Reply with a GitHub suggested change to these lines, edited in place, e.g. to turn a bot's or reviewer's comment into the fix"
              onClick={() => {
                setReply('')
                setRsugg(original.join('\n'))
              }}
            >
              Suggest change
            </button>
          )}
          <button className={btn} disabled={busy || !c.threadId} onClick={() => void run(() => window.api.resolvePrThread(ws.id, c.threadId!))}>
            Resolve
          </button>
          <button className={`${btn} flex items-center gap-1`} onClick={() => void sendToAgent(ws, threadPrompt(c, pr, theirs))}>
            <IconBot width={12} height={12} /> Ask agent
          </button>
        </div>
      )}
    </div>
  )
}

/** The arrow on a hunk header (or under the last hunk) that shows hidden unchanged lines, as on GitHub. */
function ExpandButton({ dir, hidden, onClick }: { dir: 'up' | 'down'; hidden?: number; onClick: () => void }) {
  const where = dir === 'up' ? 'above' : 'below'
  const label =
    hidden == null ? `Show more lines ${where}` : hidden <= EXPAND_STEP ? `Show the ${hidden} hidden line${hidden === 1 ? '' : 's'}` : `Show ${EXPAND_STEP} more lines ${where}`
  return (
    <button title={label} aria-label={label} className="inline-flex h-[20px] w-8 items-center justify-center rounded text-muted hover:bg-hover hover:text-fg" onClick={onClick}>
      <IconUp width={12} height={12} className={dir === 'down' ? 'rotate-180' : undefined} />
    </button>
  )
}
