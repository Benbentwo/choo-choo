import { describe, expect, it } from 'vitest'
import { ACCENTS, DEFAULT_APPEARANCE, STATUS_DARK, STATUS_LIGHT, THEMES, TOKEN_LABELS, contrastFg, isDarkColor, resolveAccent, resolveTheme } from '../src/shared/themes'

describe('themes', () => {
  it('gives every theme the same set of color tokens', () => {
    const keys = Object.keys(THEMES[0].tokens).sort()
    for (const t of THEMES) expect(Object.keys(t.tokens).sort()).toEqual(keys)
  })

  it('defaults to the Choo Choo brand look', () => {
    expect(DEFAULT_APPEARANCE).toMatchObject({ theme: 'choo', accent: 'choo', uiFont: 'manrope', monoFont: 'jetbrains' })
    expect(resolveTheme('choo', false).tokens.bg).toBe('#202226')
    expect(resolveAccent('choo', true)).toBe('#f4773d')
    expect(resolveAccent('choo', false)).toBe('#9c431a')
  })

  it('keeps the original dark palette available', () => {
    expect(resolveTheme('dark', false).tokens.bg).toBe('#1a1817')
  })

  it('includes the Cyber Wave theme from Warp and its accent', () => {
    expect(resolveTheme('cyberwave', false)).toMatchObject({ label: 'Cyber Wave', dark: true })
    expect(resolveAccent('cyberwave', true)).toBe('#ff8ffd')
  })

  it('follows the OS for the system theme and falls back for unknown ids', () => {
    expect(resolveTheme('system', true).id).toBe('choo')
    expect(resolveTheme('system', false).id).toBe('choo-light')
    expect(resolveTheme('nope', false).id).toBe('choo')
  })

  it('resolves a custom theme, with light or dark from its background', () => {
    const paper = THEMES.find((t) => t.id === 'paper')!.tokens
    expect(resolveTheme('custom', true, { ...paper, fg: '#112233' })).toMatchObject({ id: 'custom', dark: false, tokens: { bg: paper.bg, fg: '#112233' } })
    expect(resolveTheme('custom', false, { ...paper, bg: '#101010' }).dark).toBe(true)
  })

  it('fills bad custom colors from Choo Choo and falls back when there is no custom theme', () => {
    const t = resolveTheme('custom', true, { bg: 'red', fg: '#abcdef' })
    expect(t.tokens).toMatchObject({ bg: '#202226', fg: '#abcdef', line: '#383b42' })
    expect(Object.keys(t.tokens).sort()).toEqual(Object.keys(THEMES[0].tokens).sort())
    expect(resolveTheme('custom', false).id).toBe('choo')
  })

  it('names every token for the custom theme editor', () => {
    expect(TOKEN_LABELS.map((l) => l.key).sort()).toEqual(Object.keys(THEMES[0].tokens).sort())
  })

  it('tells dark colors from light ones', () => {
    for (const t of THEMES) expect(isDarkColor(t.tokens.bg)).toBe(t.dark)
  })

  it('picks the accent shade for the theme and passes custom colors through', () => {
    const sky = ACCENTS.find((a) => a.id === 'sky')!
    expect(resolveAccent('sky', true)).toBe(sky.dark)
    expect(resolveAccent('sky', false)).toBe(sky.light)
    expect(resolveAccent('#123abc', true)).toBe('#123abc')
  })

  it('defines matching dark and light semantic status tokens with distinct readable shades', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)].map((h) => {
        const c = parseInt(h, 16) / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    expect(Object.keys(STATUS_LIGHT).sort()).toEqual(Object.keys(STATUS_DARK).sort())
    for (const [k, darkHex] of Object.entries(STATUS_DARK)) {
      const lightHex = STATUS_LIGHT[k as keyof typeof STATUS_LIGHT]
      expect(darkHex).toMatch(/^#[0-9a-f]{6}$/i)
      expect(lightHex).toMatch(/^#[0-9a-f]{6}$/i)
      // Light-mode tokens must be darker than dark-mode tokens so contrast holds on light surfaces.
      expect(lum(lightHex)).toBeLessThan(lum(darkHex))
    }
  })

  it('picks readable foreground text for light and dark accent fills', () => {
    expect(contrastFg('#f4773d')).toBe('#1a1b20')
    expect(contrastFg('#9c431a')).toBe('#ffffff')
    expect(contrastFg('#7c3aed')).toBe('#ffffff')
    expect(contrastFg('#2563eb')).toBe('#ffffff')
    expect(contrastFg('#38bdf8')).toBe('#1a1b20')
  })
})
