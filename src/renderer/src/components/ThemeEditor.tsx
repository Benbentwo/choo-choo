import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CUSTOM_THEME_ID, THEMES, TOKEN_LABELS, customTheme, type ThemeTokens } from '@shared/themes'
import { useStore } from '../store'
import { applyAppearance, pickAppearance } from '../appearance'

/** How long after the last color change the custom theme is written to disk. */
const SAVE_DELAY_MS = 400

/** Opens the custom theme palette beside the app, closing Settings so the real UI shows behind it. */
export function openThemeEditor() {
  const st = useStore.getState()
  const patch: Partial<typeof st.settings> = { theme: CUSTOM_THEME_ID }
  // The first time, start from whatever theme is showing now.
  if (!customTheme(st.settings.customTheme)) patch.customTheme = { ...currentTokens() }
  st.set({ settings: { ...st.settings, ...patch }, modal: null, themeEditor: true })
  void window.api.saveSettings(patch)
  // Show a workspace behind the palette, so there's a chat, a diff and panels to see the colors on.
  if (!st.selectedWs) {
    const live = st.workspaces.filter((w) => !w.archived && !w.orchestrator)
    const recent = [...st.history].reverse().find((id) => live.some((w) => w.id === id))
    const pick = recent ?? live.sort((a, b) => b.createdAt - a.createdAt)[0]?.id
    if (pick) st.selectWorkspace(pick)
  }
}

/** The colors on screen now, read back from the CSS variables the appearance code set. */
function currentTokens(): ThemeTokens {
  const css = getComputedStyle(document.documentElement)
  const base = THEMES[0].tokens
  return Object.fromEntries((Object.keys(base) as (keyof ThemeTokens)[]).map((k) => [k, css.getPropertyValue(`--color-${k}`).trim() || base[k]])) as ThemeTokens
}

/**
 * A palette docked to the right of the window while the person builds their theme. Colors apply to
 * the document on the next frame (CSS variables only, see `applyAppearance`'s quiet mode), without
 * touching the store, and are saved once the person pauses. Dragging a picker then doesn't re-render
 * the app, redraw terminals and diagrams, or write settings on every tick.
 */
export function ThemeEditor() {
  const open = useStore((s) => s.themeEditor)
  const saved = useStore((s) => s.settings.customTheme)
  if (!open) return null
  const start = customTheme(saved)
  return createPortal(<Palette initial={start ? start.tokens : currentTokens()} />, document.body)
}

function Palette({ initial }: { initial: ThemeTokens }) {
  const [draft, setDraft] = useState(initial)
  // The palette keeps the colors it opened with, so it stays readable whatever the person picks.
  const [ownLook] = useState(() => {
    const css = getComputedStyle(document.documentElement)
    const names = [...Object.keys(initial), 'accent'].map((k) => `--color-${k}`)
    return Object.fromEntries(names.map((n) => [n, css.getPropertyValue(n).trim()]).filter(([, v]) => v)) as React.CSSProperties
  })
  const latest = useRef(draft)
  const frame = useRef(0)
  const timer = useRef<number | undefined>(undefined)

  const persist = () => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    const st = useStore.getState()
    const tokens = latest.current
    if (st.settings.customTheme && JSON.stringify(st.settings.customTheme) === JSON.stringify(tokens)) return
    st.set({ settings: { ...st.settings, theme: CUSTOM_THEME_ID, customTheme: tokens } })
    void window.api.saveSettings({ theme: CUSTOM_THEME_ID, customTheme: tokens })
  }

  const change = (patch: Partial<ThemeTokens>) => {
    const next = { ...latest.current, ...patch }
    latest.current = next
    setDraft(next)
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      applyAppearance(pickAppearance({ ...useStore.getState().settings, theme: CUSTOM_THEME_ID, customTheme: latest.current }), false, true)
    })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(persist, SAVE_DELAY_MS)
  }

  // Save anything pending when the palette closes.
  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      if (timer.current !== undefined) persist()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )

  const close = () => useStore.getState().set({ themeEditor: false })
  const backToSettings = () => useStore.getState().set({ themeEditor: false, modal: 'settings', settingsTab: 'appearance' })
  const dark = customTheme(draft)?.dark ?? true

  return (
    <div className="no-drag anim-pop fixed top-14 right-3 bottom-3 z-40 flex w-[280px] flex-col overflow-hidden rounded-xl border border-line bg-panel text-[12px] shadow-2xl" style={ownLook}>
      <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <div className="flex-1 font-medium text-fg">Custom theme</div>
        <span className="rounded bg-raised px-1.5 py-0.5 text-[11px] text-muted">{dark ? 'Dark' : 'Light'}</span>
        <button className="rounded-md bg-accent px-2.5 py-1 font-medium text-bg hover:opacity-90" onClick={close}>
          Done
        </button>
      </div>
      <div className="border-b border-line px-3 py-2.5">
        <label className="flex items-center gap-2 text-muted">
          Start from
          <select
            className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1 text-fg outline-none"
            value=""
            onChange={(e) => {
              const t = THEMES.find((x) => x.id === e.target.value)
              if (t) change(t.tokens)
            }}
          >
            <option value="" disabled>
              Choose a theme…
            </option>
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <div className="mt-1.5 text-faint">Changes show on the app as you pick. Light or dark follows the background color.</div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
        {TOKEN_LABELS.map(({ key, label }) => (
          <label key={key} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1 text-muted hover:bg-hover hover:text-fg">
            <span className="relative h-6 w-6 shrink-0 overflow-hidden rounded-md border border-line" style={{ background: draft[key] }}>
              <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={draft[key]} onChange={(e) => change({ [key]: e.target.value })} />
            </span>
            <span className="flex-1">{label}</span>
            <HexInput value={draft[key]} onChange={(v) => change({ [key]: v })} />
          </label>
        ))}
      </div>
      <div className="border-t border-line px-3 py-2">
        <button className="text-muted hover:text-fg" onClick={backToSettings}>
          Back to Appearance settings
        </button>
      </div>
    </div>
  )
}

/** A #rrggbb field that only passes on complete colors, so typing doesn't flash half-colors. */
function HexInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <input
      className="w-[72px] rounded border border-transparent bg-transparent px-1 py-0.5 font-mono text-[11px] text-faint outline-none hover:border-line focus:border-line focus:text-fg"
      value={text}
      spellCheck={false}
      onClick={(e) => e.preventDefault()}
      onChange={(e) => {
        const v = e.target.value.trim()
        setText(v)
        const hex = v.startsWith('#') ? v : `#${v}`
        if (/^#[0-9a-f]{6}$/i.test(hex)) onChange(hex.toLowerCase())
      }}
      onBlur={() => setText(value)}
    />
  )
}
