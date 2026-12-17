import { useEffect, useRef, type ReactNode, type WheelEventHandler } from 'react'
import { createPortal } from 'react-dom'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export interface DialogProps {
  onClose: () => void
  /** Accessible dialog label (`aria-label`). */
  label: string
  /** Panel classes (width, padding, flex layout, surface). Defaults to `w-[560px] bg-panel`. */
  className?: string
  /** Backdrop alignment: centered vertically (`center`) or anchored near the top (`top`). */
  align?: 'center' | 'top'
  /** Top padding when `align="top"` (defaults to `pt-[12vh]`). */
  topClass?: string
  /** Backdrop z-index utility (defaults to `z-50`). */
  zIndex?: string
  /** Intercept Escape in capture phase so a layered dialog (e.g. over Settings) closes alone. */
  captureEscape?: boolean
  /** Prevents dismissing via Escape or clicking the backdrop (e.g. while submitting). */
  disableClose?: boolean
  testId?: string
  onWheel?: WheelEventHandler<HTMLDivElement>
  children: ReactNode
}

/**
 * Shared modal dialog: portals to `document.body` with `no-drag` on its backdrop (required in Electron
 * whenever opened from a `.drag` title bar), traps Tab focus, restores focus on close, and handles Esc.
 */
export function Dialog({
  onClose,
  label,
  className = 'w-[560px] bg-panel',
  align = 'center',
  topClass = 'pt-[12vh]',
  zIndex = 'z-50',
  captureEscape = false,
  disableClose = false,
  testId,
  onWheel,
  children
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const disableCloseRef = useRef(disableClose)
  disableCloseRef.current = disableClose

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (disableCloseRef.current) return
        if (captureEscape) {
          e.stopImmediatePropagation()
          e.preventDefault()
        }
        onCloseRef.current()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => {
        if (el.hidden || el.closest('[hidden], [inert]')) return false
        const style = getComputedStyle(el)
        return style.display !== 'none' && style.visibility !== 'hidden'
      })
      if (!focusables.length) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      if (e.shiftKey) {
        if (document.activeElement === first || !panelRef.current.contains(document.activeElement)) {
          e.preventDefault()
          last.focus()
        }
      } else if (document.activeElement === last || !panelRef.current.contains(document.activeElement)) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey, captureEscape)
    return () => {
      window.removeEventListener('keydown', onKey, captureEscape)
      if (prev && prev.isConnected) prev.focus()
    }
  }, [captureEscape])

  const layout = align === 'top' ? `flex items-start justify-center ${topClass}` : 'grid place-items-center'

  return createPortal(
    <div
      className={`anim-backdrop no-drag fixed inset-0 ${zIndex} ${layout} bg-black/50`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !disableClose) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-testid={testId}
        onWheel={onWheel}
        className={`anim-pop max-w-[92vw] rounded-xl border border-line shadow-2xl ${className}`}
      >
        {children}
      </div>
    </div>,
    document.body
  )
}
