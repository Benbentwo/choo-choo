// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { CommentBody, DraftEditor } from '../src/renderer/src/components/DraftComment'

const html = (text: string, original?: string[]) => {
  const div = document.createElement('div')
  div.innerHTML = renderToStaticMarkup(createElement(CommentBody, { text, original }))
  return div
}

describe('CommentBody', () => {
  it('formats Markdown as GitHub does', () => {
    const d = html('Use **this** and `that`\n\n```ts\nconst a = 1\n```')
    expect(d.querySelector('strong')?.textContent).toBe('this')
    expect(d.querySelector('p code')?.textContent).toBe('that')
    expect(d.querySelector('pre')?.textContent).toContain('const a = 1')
  })

  it('draws a suggestion block as a diff against the lines it replaces', () => {
    const d = html('Rename it\n\n```suggestion\nconst b = 1\n```', ['const a = 1'])
    const s = d.querySelector('[data-testid="suggestion"]')!
    expect(s.textContent).toContain('Suggested change')
    const rows = [...s.querySelectorAll('.flex')].map((r) => r.textContent)
    expect(rows).toEqual(['-const a = 1', '+const b = 1'])
    expect(d.querySelector('pre')).toBeNull()
  })
})

describe('DraftEditor', () => {
  it('restores draftValue, syncs external text updates, and resets to AI draft', () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const onChange = vi.fn()
    const onSave = vi.fn()
    const onCancel = vi.fn()

    try {
      act(() => {
        root.render(createElement(DraftEditor, { text: 'saved v1', draftValue: 'in-progress edit', aiText: 'original ai', onChange, onSave, onCancel }))
      })
      const ta = host.querySelector('textarea')!
      expect(ta.value).toBe('in-progress edit')

      // Reset to AI draft restores aiText and reports via onChange.
      const resetBtn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Reset to AI draft')!
      expect(resetBtn).toBeTruthy()
      act(() => {
        resetBtn.click()
      })
      expect(ta.value).toBe('original ai')
      expect(onChange).toHaveBeenLastCalledWith('original ai')

      // External update to `text` when there is no unsaved draftValue updates the textarea instead of staying stale.
      act(() => {
        root.render(createElement(DraftEditor, { text: 'rewritten by agent', draftValue: undefined, aiText: 'original ai', onChange, onSave, onCancel }))
      })
      expect(ta.value).toBe('rewritten by agent')
    } finally {
      act(() => root.unmount())
      host.remove()
    }
  })
})
