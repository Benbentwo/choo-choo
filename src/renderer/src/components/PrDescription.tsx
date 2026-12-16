import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PrInfo, Workspace } from '@shared/types'
import { reportError } from '../store'
import { keyLabel, mod } from '../keys'
import { CommentBody } from './DraftComment'

/**
 * The PR's title and description, to read formatted or edit and save back to GitHub.
 * Portaled with a no-drag backdrop: it opens from the right panel's header, a drag region.
 */
export function PrDescriptionDialog({ ws, pr, readOnly, onClose, onSaved }: { ws: Workspace; pr: PrInfo; readOnly?: boolean; onClose: () => void; onSaved?: () => void }) {
  const [orig, setOrig] = useState<{ title: string; body: string } | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = !!orig && (title !== orig.title || body !== orig.body)

  useEffect(() => {
    let live = true
    window.api.getPrDescription(ws.id).then(
      (d) => {
        if (!live) return
        setOrig(d)
        setTitle(d.title)
        setBody(d.body)
      },
      (e) => live && setError((e as Error).message || 'Could not load the PR description')
    )
    return () => {
      live = false
    }
  }, [ws.id, pr.number])

  const close = () => {
    if (dirty && !window.confirm('Discard your changes to the PR description?')) return
    onClose()
  }

  const save = async () => {
    if (!dirty || saving || !title.trim()) return
    setSaving(true)
    try {
      await window.api.editPrDescription(ws.id, title, body)
      setOrig({ title: title.trim(), body })
      setTitle(title.trim())
      setEditing(false)
      onSaved?.()
    } catch (e) {
      reportError(e)
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      else if (e.key === 'Enter' && mod(e) && editing) void save()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return createPortal(
    <div className="no-drag fixed inset-0 z-50 flex items-center justify-center bg-black/40" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="flex max-h-[80vh] w-[640px] max-w-[calc(100vw-32px)] flex-col rounded-lg border border-line bg-raised text-fg shadow-xl" data-testid="pr-description">
        <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
          <span className="flex-1 font-semibold">Description of #{pr.number}</span>
          {orig && !editing && !readOnly && (
            <button className="rounded-md border border-line px-2 py-0.5 text-[12px] hover:bg-hover" onClick={() => setEditing(true)} data-testid="pr-description-edit">
              Edit
            </button>
          )}
          <button className="rounded-md px-2 py-0.5 text-[12px] text-muted hover:bg-hover" onClick={() => void window.api.openExternal(pr.url)}>
            GitHub
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {error ? (
            <div className="text-[12.5px] text-del">{error}</div>
          ) : !orig ? (
            <div className="text-[12.5px] text-faint">Loading…</div>
          ) : editing ? (
            <div className="flex flex-col gap-2">
              <input
                autoFocus
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title"
                className="rounded-md border border-line bg-bg px-2 py-1.5 font-semibold outline-none focus:border-faint"
                data-testid="pr-description-title"
              />
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Describe what changed and why (Markdown)"
                rows={16}
                className="min-h-[200px] resize-y rounded-md border border-line bg-bg px-2 py-1.5 font-mono text-[12.5px] outline-none focus:border-faint"
                data-testid="pr-description-body"
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="selectable text-[15px] font-semibold">{orig.title}</div>
              {orig.body.trim() ? <CommentBody text={orig.body} className="text-[13px]" /> : <div className="text-[12.5px] text-faint">No description.</div>}
            </div>
          )}
        </div>
        {editing && (
          <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-2.5">
            <button
              className="rounded-md px-2.5 py-1 text-muted hover:bg-hover"
              onClick={() => {
                if (orig) {
                  setTitle(orig.title)
                  setBody(orig.body)
                }
                setEditing(false)
              }}
            >
              Cancel
            </button>
            <button
              className="rounded-md bg-accent/15 px-2.5 py-1 text-accent hover:bg-accent/25 disabled:opacity-40"
              disabled={!dirty || saving || !title.trim()}
              onClick={() => void save()}
              title={keyLabel('Save to GitHub (⌘↵)')}
              data-testid="pr-description-save"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
