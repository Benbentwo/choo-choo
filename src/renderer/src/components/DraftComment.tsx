import { Children, isValidElement, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { commentText, splitSuggestion } from '@shared/prReview'
import { keyLabel, mod } from '../keys'
import { MARKDOWN_COMPONENTS } from './CodeBlock'

/** A ```suggestion block as GitHub shows it: the commented lines in red, then what replaces them in green. */
export function SuggestionDiff({ code, original }: { code: string; original?: string[] }) {
  const added = code.replace(/\n$/, '').split('\n')
  const row = (kind: 'del' | 'add', text: string, i: number) => (
    <div key={`${kind}${i}`} className={`flex ${kind === 'add' ? 'bg-add/10' : 'bg-del/10'}`}>
      <span className={`w-5 shrink-0 text-center select-none ${kind === 'add' ? 'text-add' : 'text-del'}`}>{kind === 'add' ? '+' : '-'}</span>
      <span className="pr-2 whitespace-pre">{text || ' '}</span>
    </div>
  )
  return (
    <div className="my-1.5 overflow-hidden rounded-md border border-line" data-testid="suggestion">
      <div className="border-b border-line bg-raised px-2 py-0.5 text-[11px] text-faint">Suggested change</div>
      <div className="selectable overflow-x-auto bg-bg py-0.5 font-mono text-[11.5px] leading-[18px]">
        {/* As wide as the longest line, so each row's red/green runs the full width when scrolled. */}
        <div className="w-max min-w-full">
          {(original ?? []).map((t, i) => row('del', t, i))}
          {added.map((t, i) => row('add', t, i))}
        </div>
      </div>
    </div>
  )
}

/** The text and language of a fenced block's <code> child. */
function fenced(children: ReactNode): { lang?: string; text: string } | null {
  const child = Children.toArray(children)[0]
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return null
  const lang = child.props.className?.match(/language-(\S+)/)?.[1]
  return { lang, text: Children.toArray(child.props.children).join('') }
}

/**
 * A review comment's body, formatted as GitHub formats it: Markdown with tables, task lists and code
 * blocks, and a ```suggestion block drawn as a diff against `original`, the lines it replaces.
 */
export function CommentBody({ text, original, className = '' }: { text: string; original?: string[]; className?: string }) {
  const components = useMemo<Components>(
    () => ({
      ...MARKDOWN_COMPONENTS,
      pre: (props: ComponentProps<'pre'> & { node?: unknown }) => {
        const f = fenced(props.children)
        if (f?.lang === 'suggestion') return <SuggestionDiff code={f.text} original={original} />
        const Pre = MARKDOWN_COMPONENTS.pre as (p: ComponentProps<'pre'>) => ReactNode
        return <Pre {...props} />
      }
    }),
    // Keyed on the lines' text: a new array with the same lines shouldn't remount the code blocks.
    [original?.join('\n')]
  )
  return (
    <div className={`selectable prose-chat min-w-0 break-words [&>:first-child]:mt-0 [&>:last-child]:mb-0 ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
}

/** A draft review comment as GitHub shows it: the formatted message, then its suggested change, if any. */
export function DraftText({ text, clamp, original }: { text: string; clamp?: boolean; original?: string[] }) {
  return <CommentBody text={text} original={original} className={clamp ? 'max-h-[4.8em] overflow-hidden' : ''} />
}

/**
 * The suggested change, edited in place: the commented lines as code to rewrite, with the diff GitHub
 * will show updating as you type.
 */
export function SuggestionEditor({ value, onChange, original, onRemove, autoFocus }: { value: string; onChange: (v: string) => void; original?: string[]; onRemove?: () => void; autoFocus?: boolean }) {
  return (
    <div className="flex flex-col gap-1" data-testid="suggestion-editor">
      <div className="flex items-center gap-2 text-[11px] text-faint">
        <span>Edit the lines to suggest a change</span>
        <span className="flex-1" />
        {original && original.length > 0 && value !== original.join('\n') && (
          <button className="hover:text-fg" onClick={() => onChange(original.join('\n'))}>
            Reset
          </button>
        )}
        {onRemove && (
          <button className="hover:text-fg" onClick={onRemove}>
            Remove suggestion
          </button>
        )}
      </div>
      <textarea
        autoFocus={autoFocus}
        rows={Math.min(14, Math.max(2, value.split('\n').length + 1))}
        className="w-full resize-y rounded-md border border-line bg-bg px-2 py-1.5 font-mono text-[11.5px] leading-[18px] whitespace-pre outline-none"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          // Tab indents, as in a code editor.
          if (e.key !== 'Tab' || e.shiftKey) return
          e.preventDefault()
          const t = e.currentTarget
          const at = t.selectionStart
          onChange(`${value.slice(0, at)}  ${value.slice(t.selectionEnd)}`)
          requestAnimationFrame(() => t.setSelectionRange(at + 2, at + 2))
        }}
        spellCheck={false}
      />
      {original && original.length > 0 && <SuggestionDiff code={value} original={original} />}
    </div>
  )
}

/**
 * Edits a draft comment: the message and, in its own box, the suggested change that replaces the
 * commented lines. Saving joins them back into one ```suggestion comment. ⌘↵ saves, Esc cancels.
 * `original` is the commented lines: Suggest change starts from them. `draftValue` restores an
 * in-progress edit across pane/file switches, and `onChange` reports live edits to the store so
 * switching tabs or clicking Submit can never silently post an old version.
 */
export function DraftEditor({
  text,
  draftValue,
  aiText,
  lines,
  original,
  suggest,
  onChange,
  onSave,
  onCancel
}: {
  text: string
  draftValue?: string
  aiText?: string
  lines?: string
  original?: string[]
  suggest?: boolean
  onChange?: (text: string) => void
  onSave: (text: string) => void
  onCancel: () => void
}) {
  const initial = splitSuggestion(draftValue ?? text)
  const [message, setMessage] = useState(initial.message)
  const [suggestion, setSuggestion] = useState<string | null>(initial.suggestion ?? (suggest && original?.length ? original.join('\n') : null))
  const lastSaved = useRef(text)
  // If the saved comment changes externally (e.g. the review agent rewrote it or it was saved in
  // another pane) and there's no separate unsaved draft, sync the editor so Save can't overwrite it with stale text.
  useEffect(() => {
    if (text === lastSaved.current) return
    lastSaved.current = text
    if (draftValue === undefined) {
      const next = splitSuggestion(text)
      setMessage(next.message)
      setSuggestion(next.suggestion ?? null)
    }
  }, [text, draftValue])
  const updateMessage = (m: string) => {
    setMessage(m)
    onChange?.(commentText(m, suggestion))
  }
  const updateSuggestion = (s: string | null) => {
    setSuggestion(s)
    onChange?.(commentText(message, s))
  }
  const current = commentText(message, suggestion)
  const ok = !!current
  const canResetAi = !!aiText && current !== aiText
  const resetToAi = () => {
    if (!aiText) return
    const next = splitSuggestion(aiText)
    setMessage(next.message)
    setSuggestion(next.suggestion ?? null)
    onChange?.(aiText)
  }
  const save = () => {
    if (!ok) return
    onSave(current)
  }
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && mod(e)) {
      e.preventDefault()
      save()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      onCancel()
    }
  }
  const field = 'w-full resize-y rounded-md border border-line bg-bg px-2 py-1.5 outline-none placeholder:text-faint'
  return (
    <div className="mt-1 flex flex-col gap-1.5" onKeyDown={keys}>
      <textarea autoFocus={!suggest} rows={3} className={field} value={message} onChange={(e) => updateMessage(e.target.value)} placeholder="Comment" />
      {suggestion !== null ? (
        <SuggestionEditor autoFocus={suggest} value={suggestion} onChange={(v) => updateSuggestion(v)} original={original} onRemove={() => updateSuggestion(null)} />
      ) : (
        <button
          className="self-start rounded-md border border-line px-2 py-0.5 text-[12px] text-muted hover:bg-hover hover:text-fg"
          title={`Suggest the code that replaces ${lines ?? 'the commented lines'}`}
          onClick={() => updateSuggestion(original?.join('\n') ?? '')}
        >
          <span className="font-mono text-[11px]">±</span> Suggest change
        </button>
      )}
      <div className="flex items-center justify-end gap-2 text-[12px]">
        <span className="mr-auto text-[11px] text-faint">{keyLabel('⌘↵ to save')}</span>
        {canResetAi && (
          <button className="text-muted hover:text-fg" title="Restore the comment the AI originally drafted" onClick={resetToAi}>
            Reset to AI draft
          </button>
        )}
        <button className="text-muted hover:text-fg" onClick={onCancel}>
          Cancel
        </button>
        <button className="rounded-md bg-fg px-2 py-0.5 font-medium text-bg disabled:opacity-40" disabled={!ok} onClick={save}>
          Save
        </button>
      </div>
    </div>
  )
}
