import { useEffect, useRef, useState } from 'react'
import { Compartment, EditorSelection, EditorState, Transaction } from '@codemirror/state'
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, indentOnInput, syntaxHighlighting } from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import type { Workspace } from '@shared/types'
import { highlighter, languageFor } from '../syntax'
import { AUTOSAVE_MS, DISK_POLL_MS, onDiskChange, statusLabel, type SaveStatus } from '../fileEdit'
import { setEditing, useStore } from '../store'

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '12px', backgroundColor: 'transparent', color: 'var(--color-fg)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)', lineHeight: '20px' },
  '.cm-content': { caretColor: 'var(--color-accent)', padding: '4px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--color-accent)' },
  '.cm-gutters': { backgroundColor: 'var(--color-panel)', color: 'var(--color-faint)', border: 'none' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 12px 0 8px', minWidth: '40px' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--color-hover) 45%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--color-fg)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'color-mix(in srgb, var(--color-accent) 28%, transparent) !important'
  },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--color-accent) 14%, transparent)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--color-accent) 25%, transparent)' },
  '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--color-accent) 50%, transparent)' },
  '.cm-matchingBracket': { backgroundColor: 'var(--color-hover)', outline: '1px solid var(--color-line)' },
  '.cm-panels': { backgroundColor: 'var(--color-panel)', color: 'var(--color-fg)', fontFamily: 'inherit' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--color-line)' },
  '.cm-panel.cm-search': { padding: '6px 10px', fontSize: '12px' },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': {
    background: 'var(--color-raised)',
    color: 'var(--color-fg)',
    border: '1px solid var(--color-line)',
    borderRadius: '4px',
    fontSize: '12px'
  },
  '.cm-panel.cm-search label': { fontSize: '12px', color: 'var(--color-muted)' }
})

/** Unsaved text of editors closed while asking which version to keep, by workspace and path. */
const pending = new Map<string, string>()

/**
 * A workspace file open for editing. Edits save on their own a moment after typing stops (or now with
 * ⌘S), and only over the text the editor last saw on disk: when the agent changes the file, the editor
 * takes the new text if there are no unsaved edits, and otherwise asks which version to keep.
 */
export function FileEditor({ ws, file, initial, line }: { ws: Workspace; file: string; initial: string; line?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  // The text on disk as of the last read or save.
  const base = useRef<string | null>(initial)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saving = useRef<Promise<void> | null>(null)
  const [status, setStatusState] = useState<SaveStatus>('saved')
  const statusRef = useRef<SaveStatus>('saved')
  const setStatus = (s: SaveStatus) => {
    statusRef.current = s
    setStatusState(s)
  }
  // The disk's text when it and the editor both changed; null when the file was deleted.
  const [disk, setDisk] = useState<{ content: string | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const lang = useRef(new Compartment())

  const text = () => view.current?.state.doc.toString() ?? base.current ?? ''

  const conflict = (content: string | null) => {
    if (timer.current) clearTimeout(timer.current)
    setDisk({ content })
    setStatus('conflict')
  }

  /** Saves the editor's text if it differs from the disk's. Waits for a save already under way. */
  const save = async (): Promise<void> => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (saving.current) await saving.current
    if (statusRef.current === 'conflict') return
    const now = text()
    if (now === base.current) {
      if (statusRef.current !== 'saved') setStatus('saved')
      return
    }
    setStatus('saving')
    saving.current = (async () => {
      const r = await window.api.writeFile(ws.id, file, now, base.current).catch((e) => ({ ok: false as const, reason: 'error' as const, message: String(e) }))
      if (r.ok) {
        base.current = now
        setError(null)
        setStatus(text() === now ? 'saved' : 'unsaved')
        if (text() !== now) schedule()
      } else if (r.reason === 'changed') conflict(r.content)
      else {
        setError(r.message)
        setStatus('error')
      }
    })()
    await saving.current
    saving.current = null
  }

  const schedule = () => {
    if (timer.current) clearTimeout(timer.current)
    if (useStore.getState().settings?.autoSave === false) return
    timer.current = setTimeout(() => void save(), AUTOSAVE_MS)
  }

  /** Puts `content` in the editor without it counting as an edit (no save, no undo step). */
  const replace = (content: string) => {
    const v = view.current
    if (!v) return
    const head = Math.min(v.state.selection.main.head, content.length)
    v.dispatch({
      changes: { from: 0, to: v.state.doc.length, insert: content },
      selection: EditorSelection.cursor(head),
      annotations: [Transaction.addToHistory.of(false), Transaction.remote.of(true)]
    })
  }

  useEffect(() => {
    const v = new EditorView({
      parent: box.current!,
      state: EditorState.create({
        doc: initial,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true }),
          syntaxHighlighting(highlighter),
          lang.current.of([]),
          keymap.of([
            {
              key: 'Mod-s',
              preventDefault: true,
              run: () => {
                void save()
                return true
              }
            },
            ...searchKeymap,
            ...historyKeymap,
            indentWithTab,
            ...defaultKeymap
          ]),
          EditorView.contentAttributes.of({ 'aria-label': `Edit ${file}`, 'data-testid': 'file-editor', spellcheck: 'false' }),
          theme,
          EditorView.updateListener.of((u) => {
            if (!u.docChanged || u.transactions.every((t) => t.annotation(Transaction.remote))) return
            if (statusRef.current === 'conflict') return
            setStatus('unsaved')
            schedule()
          })
        ]
      })
    })
    view.current = v
    // Back on a tab that was asking which version to keep: bring the unsaved text back and ask again.
    const key = `${ws.id}\u0000${file}`
    const left = pending.get(key)
    pending.delete(key)
    if (left !== undefined && left !== initial) {
      replace(left)
      conflict(initial)
    }
    if (line && line <= v.state.doc.lines) {
      const at = v.state.doc.line(line).from
      v.dispatch({ selection: EditorSelection.cursor(at), effects: EditorView.scrollIntoView(at, { y: 'center' }) })
    }
    v.focus()
    void languageFor(file).then((ext) => ext && view.current === v && v.dispatch({ effects: lang.current.reconfigure(ext) }))
    return () => {
      // Leaving the tab (or the editor) keeps what was typed: save it on the way out, or hold on to it
      // while the person still has to pick a version.
      if (statusRef.current === 'conflict') pending.set(key, v.state.doc.toString())
      else if (v.state.doc.toString() !== base.current) {
        if (timer.current) clearTimeout(timer.current)
        void window.api.writeFile(ws.id, file, v.state.doc.toString(), base.current)
      }
      v.destroy()
      view.current = null
    }
  }, [ws.id, file])

  // Watch the file on disk: the agent edits the same worktree. Pause polling while the window is hidden.
  useEffect(() => {
    const check = () => {
      if (document.hidden || saving.current || statusRef.current === 'conflict') return
      void window.api.readFile(ws.id, file).then(
        (f) => {
          if (saving.current || statusRef.current === 'conflict') return
          const next = f.content
          if (next === null && f.reason !== 'File not found') return
          switch (onDiskChange(text(), base.current, next)) {
            case 'reload':
              base.current = next
              replace(next!)
              setStatus('saved')
              break
            case 'conflict':
              conflict(next)
              break
          }
        },
        () => {}
      )
    }
    const id = setInterval(check, DISK_POLL_MS)
    const onVisible = () => {
      if (!document.hidden) check()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ws.id, file])

  const useDisk = () => {
    if (!disk) return
    base.current = disk.content
    if (disk.content !== null) replace(disk.content)
    setDisk(null)
    setStatus('saved')
  }
  const keepMine = () => {
    if (!disk) return
    base.current = disk.content
    setDisk(null)
    setStatus('unsaved')
    void save()
  }
  const done = () => {
    if (statusRef.current === 'conflict') return
    void save().then(() => setEditing(ws.id, file, false))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col font-mono text-[12px] leading-[20px]">
      <div className="flex h-[34px] shrink-0 items-center gap-3 border-b border-line bg-panel px-4 text-muted">
        <span className="min-w-0 flex-1 truncate">{file}</span>
        <span
          data-testid="file-save-status"
          className={`shrink-0 font-sans text-[12px] ${status === 'error' || status === 'conflict' ? 'text-del' : status === 'saved' ? 'text-faint' : 'text-muted'}`}
          title={error ?? 'Edits save a moment after you stop typing (Settings › General › Auto save). ⌘S saves now.'}
        >
          {statusLabel(status)}
        </span>
        <button
          data-testid="file-edit-done"
          className="shrink-0 rounded border border-line px-2 py-0.5 font-sans text-[12px] text-fg hover:bg-hover"
          onClick={done}
          disabled={status === 'conflict'}
          title={status === 'conflict' ? 'Pick a version first' : 'Save and go back to reading the file'}
        >
          Done
        </button>
      </div>
      {disk && (
        <div data-testid="file-conflict" className="flex shrink-0 items-center gap-3 border-b border-line bg-raised px-4 py-2 font-sans text-[12px]">
          <span className="min-w-0 flex-1 text-fg">
            {disk.content === null ? 'This file was deleted on disk while you were editing it.' : 'This file changed on disk while you were editing it, likely by the agent.'} Your edits haven't been saved.
          </span>
          <button className="shrink-0 rounded border border-line px-2 py-0.5 hover:bg-hover" onClick={useDisk} disabled={disk.content === null} data-testid="file-conflict-disk">
            Use the disk version
          </button>
          <button className="shrink-0 rounded border border-line px-2 py-0.5 hover:bg-hover" onClick={keepMine} data-testid="file-conflict-mine">
            {disk.content === null ? 'Save mine again' : 'Keep mine'}
          </button>
        </div>
      )}
      {error && status === 'error' && <div className="shrink-0 border-b border-line bg-raised px-4 py-2 font-sans text-[12px] text-del">Couldn't save: {error}</div>}
      <div ref={box} className="selectable min-h-0 flex-1 overflow-hidden [&_.cm-editor]:h-full" />
    </div>
  )
}
