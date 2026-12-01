import { isMac } from './platform'

/** The app's main shortcut modifier: ⌘ on macOS, Ctrl on Windows and Linux. */
export function mod(e: { metaKey: boolean; ctrlKey: boolean }, mac = isMac()): boolean {
  return mac ? e.metaKey : e.ctrlKey
}

const NAMES: Record<string, string> = { '⌘': 'Ctrl', '⌃': 'Ctrl', '⌥': 'Alt', '⇧': 'Shift' }
const KEYS: Record<string, string> = { '↩': 'Enter', '↵': 'Enter', '⌫': 'Backspace', '⎋': 'Esc', '⇥': 'Tab' }

/**
 * A shortcut label written the macOS way (`⌘⇧K`), as shown on this platform: unchanged on macOS,
 * `Ctrl+Shift+K` elsewhere. Modifier symbols must come first; the rest is the key. Text around a
 * shortcut, like `Send (⌘↩)`, is converted too.
 */
export function keyLabel(label: string, mac = isMac()): string {
  if (mac) return label
  // The key is "-click", a word (K, Enter, F5) or one other character (\ , / ↩ ↑).
  return label.replace(/[⌘⌃⌥⇧]+(?:-click|[A-Za-z0-9]+|[^\s⌘⌃⌥⇧])?/g, (combo) => {
    const mods: string[] = []
    let i = 0
    while (i < combo.length && NAMES[combo[i]]) {
      const name = NAMES[combo[i]]
      if (!mods.includes(name)) mods.push(name)
      i++
    }
    // Ctrl first, then Alt, then Shift, the usual Windows order.
    mods.sort((a, b) => ['Ctrl', 'Alt', 'Shift'].indexOf(a) - ['Ctrl', 'Alt', 'Shift'].indexOf(b))
    const key = combo.slice(i)
    if (key === '-click') return `${mods.join('+')}-click`
    const keyName = KEYS[key] ?? key
    return keyName ? [...mods, keyName].join('+') : mods.join('+')
  })
}
