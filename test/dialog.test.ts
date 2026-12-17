// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Dialog, type DialogProps } from '../src/renderer/src/components/Dialog'

// Tell React 19 this environment supports act().
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

function mount(props: Omit<DialogProps, 'children'>, children = createElement('button', null, 'OK')) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root!.render(createElement(Dialog, { ...props, children }))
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

describe('Dialog', () => {
  it('portals to document.body with no-drag and ARIA dialog attributes', () => {
    mount({ onClose: vi.fn(), label: 'Test modal', testId: 'test-dialog' })
    const dialog = document.body.querySelector('[data-testid="test-dialog"]') as HTMLElement | null
    expect(dialog).not.toBeNull()
    expect(container!.contains(dialog)).toBe(false)
    expect(dialog!.getAttribute('role')).toBe('dialog')
    expect(dialog!.getAttribute('aria-modal')).toBe('true')
    expect(dialog!.getAttribute('aria-label')).toBe('Test modal')
    expect(dialog!.parentElement!.className).toContain('no-drag')
  })

  it('closes on Escape and backdrop mousedown, but not panel mousedown', () => {
    const onClose = vi.fn()
    mount({ onClose, label: 'Close test', testId: 'close-dialog' })
    const dialog = document.body.querySelector('[data-testid="close-dialog"]') as HTMLElement
    const backdrop = dialog.parentElement!

    act(() => {
      dialog.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()

    act(() => {
      backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('blocks Escape and backdrop close when disableClose is true', () => {
    const onClose = vi.fn()
    mount({ onClose, label: 'Busy modal', disableClose: true, testId: 'busy-dialog' })
    const backdrop = document.body.querySelector('[data-testid="busy-dialog"]')!.parentElement!

    act(() => {
      backdrop.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('intercepts Escape before bubble listeners when captureEscape is true', () => {
    const outer = vi.fn()
    const inner = vi.fn()
    window.addEventListener('keydown', outer)
    try {
      mount({ onClose: inner, label: 'Layered modal', captureEscape: true })
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      expect(inner).toHaveBeenCalledTimes(1)
      expect(outer).not.toHaveBeenCalled()
    } finally {
      window.removeEventListener('keydown', outer)
    }
  })

  it('traps Tab focus inside the panel and restores previous focus on unmount', () => {
    const trigger = document.createElement('button')
    trigger.textContent = 'Open'
    document.body.appendChild(trigger)
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    mount(
      { onClose: vi.fn(), label: 'Focus modal', testId: 'focus-dialog' },
      createElement(
        'div',
        null,
        createElement('button', { id: 'first' }, 'First'),
        createElement('button', { id: 'last' }, 'Last')
      )
    )
    const first = document.getElementById('first') as HTMLButtonElement
    const last = document.getElementById('last') as HTMLButtonElement

    last.focus()
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    })
    expect(document.activeElement).toBe(first)

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }))
    })
    expect(document.activeElement).toBe(last)

    act(() => root!.unmount())
    root = null
    expect(document.activeElement).toBe(trigger)
  })
})
