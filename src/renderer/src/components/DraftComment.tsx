import { useState } from 'react'
import { preparedText, splitSuggestion } from '@shared/prReview'
import { keyLabel, mod } from '../keys'

/** A draft review comment as GitHub shows it: the message, then its suggested change, if any. */
export function DraftText({ text, clamp }: { text: string; clamp?: boolean }) {
  const { message, suggestion } = splitSuggestion(text)
  return (
    <>
      <div className={`selectable whitespace-pre-wrap ${clamp ? 'line-clamp-3' : ''}`}>{message}</div>
      {suggestion !== undefined && (
        <div className="mt-1.5 overflow-hidden rounded-md border border-line" data-testid="suggestion">
          <div className="border-b border-line bg-raised px-2 py-0.5 text-[11px] text-faint">Suggested change</div>
          <pre className="selectable overflow-x-auto bg-panel px-2 py-1 font-mono text-[11.5px] text-add">{suggestion || ' '}</pre>
        </div>
      )}
    </>
  )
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
