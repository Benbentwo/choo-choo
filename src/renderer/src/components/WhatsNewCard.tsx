import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { WhatsNewAction, WhatsNewEntry } from '@shared/whatsNew'
import { useStore, reportError } from '../store'

/** The bundled GIFs by file name (docs/prd/whats-new.md). Vite fingerprints them into the build. */
const GIFS = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/whats-new/*', { eager: true, query: '?url', import: 'default' }) as Record<string, string>).map(([path, url]) => [
    path.split('/').pop()!,
    url
  ])
)

// The open card: shared by the launch check, the command palette and Settings › Updates.
type Open = { entries: WhatsNewEntry[]; markSeen: boolean } | null
let open: Open = null
const listeners = new Set<() => void>()
const setOpen = (next: Open) => ((open = next), listeners.forEach((fn) => fn()))
const useOpen = () =>
  useSyncExternalStore(
    (fn) => (listeners.add(fn), () => void listeners.delete(fn)),
    () => open
  )

/** Reopens the card with the newest release's highlights (command palette, Settings › Updates). */
export function openWhatsNew() {
  void window.api
    .whatsNew()
    .then(({ recent }) => {
      if (recent.length) setOpen({ entries: recent, markSeen: false })
      else reportError(new Error('This version has no highlights to show.'))
    })
    .catch(reportError)
}

/** Switches Settings to a section, whether or not it's already open. */
function runAction(a: WhatsNewAction) {
  if (a.kind === 'settings') {
    useStore.getState().set({ modal: 'settings', settingsTab: a.tab })
    window.dispatchEvent(new CustomEvent('choo:settings-tab', { detail: a.tab }))
  }
}

/**
 * Mounted once in App. On launch it asks the main process for highlights this update brought, and shows
 * them; dismissing or finishing the card marks them seen. Also draws the "Show me" spotlight.
 */
export function WhatsNewHost() {
  const card = useOpen()
  const [spot, setSpot] = useState<WhatsNewEntry | null>(null)
  const endSpot = useCallback(() => setSpot(null), [])
  useEffect(() => {
    void window.api
      .whatsNew()
      .then(({ pending }) => pending.length && setOpen({ entries: pending, markSeen: true }))
      .catch(() => {})
  }, [])
  const close = () => {
    if (card?.markSeen) void window.api.whatsNewSeen(card.entries.map((e) => e.id)).catch(reportError)
    setOpen(null)
  }
  return (
    <>
      {card && (
        <WhatsNewCard
          entries={card.entries}
          onClose={close}
          onShow={(e) => {
            close()
            if (e.action) runAction(e.action)
            if (e.target) setSpot(e)
          }}
        />
      )}
      {spot?.target && <Spotlight target={spot.target} title={spot.title} onDone={endSpot} />}
    </>
  )
}

const btn = 'rounded-md border border-line px-2.5 py-1 text-[12.5px] hover:bg-hover disabled:opacity-40'
const primary = 'rounded-md bg-fg px-3 py-1 text-[12.5px] font-medium text-bg'

/** Esc closes the top layer only, not Settings underneath. */
function useEscape(fn: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      e.preventDefault()
      fn()
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [fn])
}

function WhatsNewCard({ entries, onClose, onShow }: { entries: WhatsNewEntry[]; onClose: () => void; onShow: (e: WhatsNewEntry) => void }) {
  const [i, setI] = useState(0)
  const e = entries[Math.min(i, entries.length - 1)]
  const many = entries.length > 1
  const last = i === entries.length - 1
  const go = useCallback((d: number) => setI((n) => Math.max(0, Math.min(n + d, entries.length - 1))), [entries.length])
  // Esc is Skip: closes the card and marks every highlight in it seen.
  useEscape(onClose)
  // A horizontal trackpad swipe moves one slide. Momentum keeps sending wheel events, so one swipe
  // counts once: the next needs a quiet moment first.
  const swipe = useRef({ dx: 0, locked: false, timer: 0 })
  const onWheel = (ev: React.WheelEvent) => {
    if (!many || Math.abs(ev.deltaX) <= Math.abs(ev.deltaY)) return
    const w = swipe.current
    window.clearTimeout(w.timer)
    w.timer = window.setTimeout(() => Object.assign(w, { dx: 0, locked: false }), 200)
    if (w.locked) return
    w.dx += ev.deltaX
    if (Math.abs(w.dx) < 40) return
    go(w.dx > 0 ? 1 : -1)
    Object.assign(w, { dx: 0, locked: true })
  }
  useEffect(() => () => window.clearTimeout(swipe.current.timer), [])
  useEffect(() => {
    if (!many) return
    const k = (ev: KeyboardEvent) => {
      if (ev.key === 'ArrowRight') go(1)
      if (ev.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [many, go])
  const gif = GIFS[e.gif]
  return createPortal(
    <div className="anim-backdrop no-drag fixed inset-0 z-[60] grid place-items-center bg-black/50" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div role="dialog" aria-label="What’s new" className="anim-pop w-[600px] max-w-[92vw] overflow-hidden rounded-xl border border-line bg-panel shadow-2xl" data-testid="whats-new-card" onWheel={onWheel}>
        <div className="border-b border-line bg-bg">
          {gif ? <img src={gif} alt="" className="block aspect-video w-full object-contain" /> : <div className="aspect-video w-full" />}
        </div>
        <div className="px-5 pb-4 pt-3.5">
          <div className="mb-0.5 text-[11px] font-medium uppercase tracking-wide text-faint">What’s new</div>
          <div className="text-[15px] font-semibold">{e.title}</div>
          <p className="mt-1 text-[13px] text-muted">{e.body}</p>
        </div>
        <div className="flex items-center gap-2 border-t border-line px-5 py-3">
          {many && (
            <>
              <button className={`${btn} mr-1`} onClick={onClose} title="Close and don’t show these again (Esc)">
                Skip
              </button>
              <button className={btn} aria-label="Previous" disabled={i === 0} onClick={() => go(-1)}>
                ‹
              </button>
              <div className="flex items-center gap-1.5">
                {entries.map((x, n) => (
                  <button
                    key={x.id}
                    aria-label={`Highlight ${n + 1}`}
                    className={`h-1.5 w-1.5 rounded-full ${n === i ? 'bg-fg' : 'bg-line hover:bg-faint'}`}
                    onClick={() => setI(n)}
                  />
                ))}
              </div>
              <button className={btn} aria-label="Next slide" disabled={last} onClick={() => go(1)}>
                ›
              </button>
              <span className="ml-1 text-[11.5px] tabular-nums text-faint" data-testid="whats-new-counter">
                {i + 1} of {entries.length}
              </span>
            </>
          )}
          <div className="flex-1" />
          {(e.target || e.action) && (
            <button className={btn} onClick={() => onShow(e)}>
              Show me
            </button>
          )}
          {last ? (
            <button key="done" className={primary} autoFocus onClick={onClose}>
              Got it
            </button>
          ) : (
            <button key="next" className={primary} autoFocus onClick={() => go(1)}>
              Next
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

type Rect = { top: number; left: number; width: number; height: number }
const PAD = 6

/**
 * Dims the window except `[data-tour=<target>]`, with a small popover beside it. The target may appear a
 * moment after the action (Settings loads its sections); if it never does, this quietly goes away.
 */
export function Spotlight({ target, title, onDone }: { target: string; title: string; onDone: () => void }) {
  const [rect, setRect] = useState<Rect | null>(null)
  useEscape(onDone)
  useLayoutEffect(() => {
    let el: Element | null = null
    let raf = 0
    const started = performance.now()
    const measure = () => {
      if (!el?.isConnected) return onDone()
      const r = el.getBoundingClientRect()
      setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 })
    }
    const find = () => {
      el = document.querySelector(`[data-tour="${CSS.escape(target)}"]`)
      if (el) {
        el.scrollIntoView({ block: 'center', inline: 'nearest' })
        return void (raf = requestAnimationFrame(measure))
      }
      if (performance.now() - started > 1500) return onDone()
      raf = requestAnimationFrame(find)
    }
    find()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [target, onDone])
  if (!rect) return null
  const below = rect.top + rect.height + 90 < window.innerHeight
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - 292))
  return createPortal(
    <div className="no-drag fixed inset-0 z-[70]" onMouseDown={onDone} data-testid="whats-new-spotlight">
      {/* The cutout: a clear box whose huge shadow dims everything around it. */}
      <div
        className="pointer-events-none fixed rounded-lg ring-2 ring-accent transition-all duration-200"
        style={{ ...rect, boxShadow: '0 0 0 9999px rgb(0 0 0 / 0.55)' }}
      />
      <div
        className="anim-pop fixed w-[280px] rounded-lg border border-line bg-panel p-3 shadow-2xl"
        style={below ? { top: rect.top + rect.height + 8, left } : { bottom: window.innerHeight - rect.top + 8, left }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-2 text-[13px] font-medium">{title}</div>
        <div className="flex justify-end">
          <button className={primary} autoFocus onClick={onDone}>
            Got it
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
