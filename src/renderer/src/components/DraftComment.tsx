import { Children, isValidElement, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { preparedText, splitSuggestion } from '@shared/prReview'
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
        {(original ?? []).map((t, i) => row('del', t, i))}
        {code.trim() || !original?.length ? added.map((t, i) => row('add', t, i)) : <div className="px-2 text-faint italic">Delete these lines</div>}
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
 * Edits a draft comment: the message and, in its own box, the suggested change that replaces the
 * commented lines. Saving joins them back into one ```suggestion comment. ⌘↵ saves, Esc cancels.
 */
export function DraftEditor({ text, lines, onSave, onCancel }: { text: string; lines?: string; onSave: (text: string) => void; onCancel: () => void }) {
  const parts = splitSuggestion(text)
  const [message, setMessage] = useState(parts.message)
  const [suggestion, setSuggestion] = useState(parts.suggestion ?? '')
  const save = () => {
    if (!message.trim()) return
    const s = suggestion.replace(/\n+$/, '')
    onSave(preparedText({ message, suggestion: s.trim() ? s : undefined }))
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
      <textarea autoFocus rows={3} className={field} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Comment" />
      <textarea
        rows={Math.min(12, Math.max(2, suggestion.split('\n').length + 1))}
        className={`${field} font-mono text-[11.5px]`}
        value={suggestion}
        onChange={(e) => setSuggestion(e.target.value)}
        placeholder={`Suggested change (optional): the code that replaces ${lines ?? 'the commented lines'}`}
        spellCheck={false}
      />
      <div className="flex items-center justify-end gap-2 text-[12px]">
        <span className="mr-auto text-[11px] text-faint">{keyLabel('⌘↵ to save')}</span>
        <button className="text-muted hover:text-fg" onClick={onCancel}>
          Cancel
        </button>
        <button className="rounded-md bg-fg px-2 py-0.5 font-medium text-bg disabled:opacity-40" disabled={!message.trim()} onClick={save}>
          Save
        </button>
      </div>
    </div>
  )
}
