import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const OPEN_DELAY_MS = 280
/** Moving between nearby controls shortly after a tooltip was shown skips the open delay. */
const WARM_WINDOW_MS = 400

/**
 * Shows any element's `title` as a styled tooltip on hover or keyboard focus, instead of the slow
 * native Electron tooltip. Mount once at the app root; give icon-only buttons a `title`.
 * While hovered/focused, the title moves to data-tip so the native tooltip doesn't also appear.
 */
export function TitleTips() {
  const [tip, setTip] = useState<{ text: string; rect: DOMRect } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useEffect(() => {
    let cur: HTMLElement | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let shownAt = 0
    let closedAt = 0

    const clearTimer = () => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
    }

    const restore = () => {
      clearTimer()
      if (cur?.dataset.tip != null) {
        cur.setAttribute('title', cur.dataset.tip)
        delete cur.dataset.tip
      }
      cur = null
      if (shownAt) {
        closedAt = Date.now()
        shownAt = 0
      }
      setTip(null)
    }

    const showFor = (el: HTMLElement, immediate: boolean) => {
      const text = el.getAttribute('title')
      if (!text) return
      el.dataset.tip = text
      el.removeAttribute('title')
      cur = el
      const reveal = () => {
        timer = undefined
        if (cur !== el || !el.isConnected) return
        shownAt = Date.now()
        setTip({ text, rect: el.getBoundingClientRect() })
      }
      if (immediate || Date.now() - closedAt < WARM_WINDOW_MS) {
        reveal()
      } else {
        timer = setTimeout(reveal, OPEN_DELAY_MS)
      }
    }

    const over = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.('[title]') as HTMLElement | null
      if (!el || el === cur) return
      restore()
      showFor(el, false)
    }
    const out = (e: MouseEvent) => {
      if (cur && !cur.contains(e.relatedTarget as Node | null)) restore()
    }
    const focusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null
      if (!target || !target.matches?.(':focus-visible')) return
      const el = target.closest?.('[title]') as HTMLElement | null
      if (!el || el === cur) return
      restore()
      showFor(el, true)
    }
    const focusOut = (e: FocusEvent) => {
      if (cur && !cur.contains(e.relatedTarget as Node | null)) restore()
    }
    const keyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') restore()
    }
    document.addEventListener('mouseover', over)
    document.addEventListener('mouseout', out)
    document.addEventListener('focusin', focusIn)
    document.addEventListener('focusout', focusOut)
    document.addEventListener('mousedown', restore, true)
    document.addEventListener('keydown', keyDown, true)
    window.addEventListener('blur', restore)
    return () => {
      restore()
      document.removeEventListener('mouseover', over)
      document.removeEventListener('mouseout', out)
      document.removeEventListener('focusin', focusIn)
      document.removeEventListener('focusout', focusOut)
      document.removeEventListener('mousedown', restore, true)
      document.removeEventListener('keydown', keyDown, true)
      window.removeEventListener('blur', restore)
    }
  }, [])

  // Below the element, flipped above near the bottom edge, and kept inside the window.
  useLayoutEffect(() => {
    if (!tip || !box.current) return setPos(null)
    const w = box.current.offsetWidth
    const h = box.current.offsetHeight
    const r = tip.rect
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8)
    const top = r.bottom + 6 + h > window.innerHeight - 8 ? r.top - h - 6 : r.bottom + 6
    setPos({ left, top })
  }, [tip])

  if (!tip) return null
  return (
    <div
      ref={box}
      role="tooltip"
      className="pointer-events-none fixed z-[100] max-w-72 rounded-md border border-line bg-raised px-2 py-1 text-[11px] whitespace-pre-line text-fg shadow-lg"
      style={pos ?? { left: -9999, top: 0 }}
    >
      {tip.text}
    </div>
  )
}
