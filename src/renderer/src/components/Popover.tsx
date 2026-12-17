import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const MARGIN = 8

export interface PopoverProps {
  /** Trigger element to position against; clicks inside it won't trigger click-outside close. */
  anchor: HTMLElement
  onClose: () => void
  /** Horizontal alignment relative to the anchor (defaults to `'left'`). */
  align?: 'left' | 'right'
  /** Preferred vertical placement relative to the anchor (defaults to `'bottom'`). Flips if clipped. */
  side?: 'bottom' | 'top'
  /** Gap in pixels between the anchor and popover (defaults to `4`). */
  offset?: number
  /** Extra classes for width, padding, overflow, etc. */
  className?: string
  /** Z-index utility (defaults to `'z-50'`). */
  zIndex?: string
  testId?: string
  children: ReactNode
}

/**
 * Shared anchored floating panel: portals to `document.body` with `no-drag`, clamps within the
 * viewport (flipping top/bottom when clipped), and closes on outside click or Escape.
 */
export function Popover({
  anchor,
  onClose,
  align = 'left',
  side = 'bottom',
  offset = 4,
  className = '',
  zIndex = 'z-50',
  testId,
  children
}: PopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const [pos, setPos] = useState<{ top: number; left: number }>(() => {
    const r = anchor.getBoundingClientRect()
    return {
      top: side === 'top' ? r.top - offset : r.bottom + offset,
      left: align === 'right' ? r.right : r.left
    }
  })

  useLayoutEffect(() => {
    const place = () => {
      const el = panelRef.current
      if (!el) return
      const r = anchor.getBoundingClientRect()
      const w = el.offsetWidth
      const h = el.offsetHeight
      const vw = window.innerWidth
      const vh = window.innerHeight

      let left = align === 'right' ? r.right - w : r.left
      left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN))

      const belowTop = r.bottom + offset
      const aboveTop = r.top - offset - h
      let top = side === 'top' ? aboveTop : belowTop
      if (side === 'bottom' && belowTop + h > vh - MARGIN && aboveTop >= MARGIN) {
        top = aboveTop
      } else if (side === 'top' && aboveTop < MARGIN && belowTop + h <= vh - MARGIN) {
        top = belowTop
      }
      top = Math.max(MARGIN, Math.min(top, vh - h - MARGIN))
      setPos({ top, left })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor, align, side, offset])

  useEffect(() => {
    const down = (e: MouseEvent) => {
      const target = e.target as Node
      if (!panelRef.current?.contains(target) && !anchor.contains(target)) onCloseRef.current()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current()
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('keydown', key)
    }
  }, [anchor])

  return createPortal(
    <div
      ref={panelRef}
      data-testid={testId}
      className={`anim-pop no-drag fixed ${zIndex} rounded-lg border border-line bg-raised shadow-xl ${className}`}
      style={{ top: pos.top, left: pos.left }}
    >
      {children}
    </div>,
    document.body
  )
}
