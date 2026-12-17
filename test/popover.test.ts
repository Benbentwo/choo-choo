// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Popover, type PopoverProps } from '../src/renderer/src/components/Popover'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

function mount(props: Omit<PopoverProps, 'children'>, children = createElement('div', null, 'Content')) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root!.render(createElement(Popover, { ...props, children }))
  })
}

afterEach(() => {
  if (root) {
    act(() => root!.unmount())
    root = null
  }
  container?.remove()
  container = null
  document.body.innerHTML = ''
})

describe('Popover', () => {
  it('portals to document.body with no-drag and closes on outside click or Escape', () => {
    const anchor = document.createElement('button')
    document.body.appendChild(anchor)
    const onClose = vi.fn()

    mount({ anchor, onClose, testId: 'test-popover' })
    const panel = document.body.querySelector('[data-testid="test-popover"]') as HTMLElement | null
    expect(panel).not.toBeNull()
    expect(container!.contains(panel)).toBe(false)
    expect(panel!.className).toContain('no-drag')

    // Click inside panel or on anchor does not close.
    act(() => {
      panel!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      anchor.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()

    // Click outside closes.
    act(() => {
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    // Escape closes.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('clamps horizontally inside the viewport when aligned right near the left edge', () => {
    const anchor = document.createElement('button')
    anchor.getBoundingClientRect = () => ({ top: 20, bottom: 44, left: 4, right: 24, width: 20, height: 24, x: 4, y: 20, toJSON: () => ({}) })
    document.body.appendChild(anchor)

    mount({ anchor, align: 'right', onClose: vi.fn(), testId: 'clamped-popover' })
    const panel = document.body.querySelector('[data-testid="clamped-popover"]') as HTMLElement
    expect(parseFloat(panel.style.left)).toBeGreaterThanOrEqual(8)
    expect(parseFloat(panel.style.top)).toBeGreaterThanOrEqual(8)
  })
})
