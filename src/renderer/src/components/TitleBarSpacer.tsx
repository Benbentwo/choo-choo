import { useLayoutEffect, useRef, useState } from 'react'
import { isMac } from '../platform'

/** Width Windows and Linux window buttons take at the right end of the title bar (titleBarOverlay). */
export const WINDOW_BUTTONS_WIDTH = 140

/**
 * Off macOS the window buttons sit over the top-right corner of the window. Put this in a title-bar
 * row (it orders itself last): when the row reaches the window's right edge it takes the room the
 * buttons need, and otherwise it has no width. On macOS it renders nothing.
 */
export function TitleBarSpacer() {
  const ref = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState(0)
  const mac = isMac()
  useLayoutEffect(() => {
    if (mac) return
    const row = ref.current?.parentElement
    if (!row) return
    const measure = () => {
      const r = row.getBoundingClientRect()
      const pad = parseFloat(getComputedStyle(row).paddingRight) || 0
      setWidth(r.right >= window.innerWidth - 1 ? Math.max(0, WINDOW_BUTTONS_WIDTH - pad) : 0)
    }
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(row)
    window.addEventListener('resize', measure)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [mac])
  if (mac) return null
  return <span ref={ref} aria-hidden className="order-last shrink-0" style={{ width }} />
}
