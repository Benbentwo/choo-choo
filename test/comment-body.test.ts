// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { CommentBody } from '../src/renderer/src/components/DraftComment'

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
