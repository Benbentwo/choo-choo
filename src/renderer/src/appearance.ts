import { useEffect } from 'react'
import {
  contrastFg,
  DEFAULT_APPEARANCE,
  DENSITY_SPACING,
  monoFontStack,
  resolveAccent,
  resolveTheme,
  STATUS_DARK,
  STATUS_LIGHT,
  SYNTAX_DARK,
  SYNTAX_LIGHT,
  uiFontStack,
  type AppearanceSettings
} from '@shared/themes'
import { useStore } from './store'
import { readCachedAppearance, writeCachedAppearance } from './appearanceCache'

export const APPEARANCE_EVENT = 'choo:appearance'
const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches

/** Light themes darken the remaining raw Tailwind palette colors still referenced in older views. */
const LIGHT_OVERRIDES: Record<string, string> = {
  '--color-sky-400': STATUS_LIGHT.info,
  '--color-sky-500': STATUS_LIGHT.info,
  '--color-yellow-400': STATUS_LIGHT.caution,
  '--color-amber-400': STATUS_LIGHT.warn,
  '--color-violet-400': STATUS_LIGHT.merged,
  '--color-sky-fg': '#ffffff',
  '--color-violet-fg': '#ffffff'
}

export function resolved(a: AppearanceSettings) {
  const theme = resolveTheme(a.theme, systemDark(), a.customTheme)
  return { theme, accent: resolveAccent(a.accent, theme.dark), mono: monoFontStack(a.monoFont) }
}

/** Colors for xterm, which can't read CSS variables. */
export function terminalTheme(a: AppearanceSettings) {
  const { theme, accent } = resolved(a)
  const t = theme.tokens
  return { background: t.bg, foreground: t.fg, cursor: accent, cursorAccent: t.bg, selectionBackground: `${accent}40` }
}

let last = ''
/**
 * Puts the appearance on the document. `quiet` only sets the CSS variables, for live previews that
 * change many times a second (the custom theme palette): it skips zoom, the first-paint cache and
 * the event that makes terminals, diagrams and add-ons re-theme, and leaves `last` alone so the
 * full apply after the change is saved still runs.
 */
export function applyAppearance(a: AppearanceSettings, animate = true, quiet = false) {
  const { theme, accent, mono } = resolved(a)
  const vars: Record<string, string> = {
    ...Object.fromEntries(Object.entries(theme.tokens).map(([k, v]) => [`--color-${k}`, v])),
    '--color-accent': accent,
    '--color-accent-fg': contrastFg(accent),
    ...Object.fromEntries(Object.entries(theme.dark ? STATUS_DARK : STATUS_LIGHT).map(([k, v]) => [`--color-${k}`, v])),
    ...Object.fromEntries(Object.entries(theme.dark ? SYNTAX_DARK : SYNTAX_LIGHT).map(([k, v]) => [`--syn-${k}`, v])),
    '--font-sans': uiFontStack(a.uiFont),
    '--font-mono': mono,
    '--spacing': DENSITY_SPACING[a.density] ?? DENSITY_SPACING.comfortable
  }
  if (!theme.dark) Object.assign(vars, LIGHT_OVERRIDES)
  const root = document.documentElement
  if (quiet) {
    for (const k of Object.keys(LIGHT_OVERRIDES)) root.style.removeProperty(k)
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
    root.dataset.theme = theme.id
    root.style.colorScheme = theme.dark ? 'dark' : 'light'
    return
  }
  const key = JSON.stringify([vars, a.uiScale, a.reduceMotion])
  if (key === last) return
  for (const k of Object.keys(LIGHT_OVERRIDES)) root.style.removeProperty(k)
  const themeChanged = last !== '' && root.dataset.theme !== theme.id
  last = key

  // Cross-fade colors when switching themes, then drop the transition so it costs nothing later.
  if (animate && themeChanged && !a.reduceMotion) {
    root.classList.add('theme-fade')
    window.setTimeout(() => root.classList.remove('theme-fade'), 320)
  }
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  root.dataset.theme = theme.id
  root.style.colorScheme = theme.dark ? 'dark' : 'light'
  root.toggleAttribute('data-reduce-motion', a.reduceMotion)
  window.api?.setZoom(a.uiScale || 1)
  writeCachedAppearance(a)
  window.dispatchEvent(new Event(APPEARANCE_EVENT))
}

/** Apply the last-used appearance before first paint, so a light theme doesn't flash dark at launch. */
export function applyCachedAppearance() {
  applyAppearance(readCachedAppearance(), false)
}

export function pickAppearance(s: AppearanceSettings): AppearanceSettings {
  const { theme, customTheme, accent, uiScale, density, uiFont, monoFont, reduceMotion } = { ...DEFAULT_APPEARANCE, ...s }
  return { theme, customTheme, accent, uiScale, density, uiFont, monoFont, reduceMotion }
}

/** Keeps the document in sync with saved settings and with macOS light/dark when the theme is "system". */
export function useAppearance() {
  const settings = useStore((s) => s.settings)
  const a = pickAppearance(settings)
  const key = JSON.stringify(a)
  useEffect(() => {
    applyAppearance(a)
    if (a.theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyAppearance(a)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}
