import { describe, it, expect } from 'vitest'
import { keyLabel, mod, terminalKey } from '../src/renderer/src/keys'

describe('keyLabel', () => {
  it('leaves labels alone on macOS', () => {
    expect(keyLabel('⌘⇧K', true)).toBe('⌘⇧K')
    expect(keyLabel('Send (⌘↩)', true)).toBe('Send (⌘↩)')
  })

  it('spells shortcuts out off macOS', () => {
    expect(keyLabel('⌘⇧K', false)).toBe('Ctrl+Shift+K')
    expect(keyLabel('⌘B', false)).toBe('Ctrl+B')
    expect(keyLabel('⌥⌘I', false)).toBe('Ctrl+Alt+I')
    expect(keyLabel('⇧⌘P', false)).toBe('Ctrl+Shift+P')
    expect(keyLabel('⌘↩', false)).toBe('Ctrl+Enter')
    expect(keyLabel('⌘\\', false)).toBe('Ctrl+\\')
    expect(keyLabel('⌘,', false)).toBe('Ctrl+,')
    expect(keyLabel('⌘/', false)).toBe('Ctrl+/')
    expect(keyLabel('⌘Enter', false)).toBe('Ctrl+Enter')
    expect(keyLabel('⌘↵', false)).toBe('Ctrl+Enter')
    expect(keyLabel('⌘⇧↵', false)).toBe('Ctrl+Shift+Enter')
    expect(keyLabel('⌘⌥W', false)).toBe('Ctrl+Alt+W')
    expect(keyLabel('⌘-click', false)).toBe('Ctrl-click')
  })

  it('converts shortcuts inside longer text', () => {
    expect(keyLabel('Hide sidebar (⌘B)', false)).toBe('Hide sidebar (Ctrl+B)')
    expect(keyLabel('drag far left to hide (⌘B)', false)).toBe('drag far left to hide (Ctrl+B)')
    expect(keyLabel('⌘K or ⌘P, then type', false)).toBe('Ctrl+K or Ctrl+P, then type')
    expect(keyLabel('⌘1–9 switch', false)).toBe('Ctrl+1–9 switch')
  })

  it('leaves text without shortcuts alone', () => {
    expect(keyLabel('Settings', false)).toBe('Settings')
  })
})

describe('mod', () => {
  it('uses ⌘ on macOS and Ctrl elsewhere', () => {
    expect(mod({ metaKey: true, ctrlKey: false }, true)).toBe(true)
    expect(mod({ metaKey: false, ctrlKey: true }, true)).toBe(false)
    expect(mod({ metaKey: false, ctrlKey: true }, false)).toBe(true)
    expect(mod({ metaKey: true, ctrlKey: false }, false)).toBe(false)
  })
})

describe('terminalKey', () => {
  const key = (k: string, o: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }> = {}) => ({ key: k, ctrlKey: true, shiftKey: false, altKey: false, metaKey: false, ...o })

  it('leaves macOS alone', () => {
    expect(terminalKey(key('c'), true, true)).toBeNull()
    expect(terminalKey(key('v'), false, true)).toBeNull()
  })

  it('copies with a selection and interrupts without one', () => {
    expect(terminalKey(key('c'), true, false)).toBe('copy')
    expect(terminalKey(key('c'), false, false)).toBeNull()
    expect(terminalKey(key('C', { shiftKey: true }), false, false)).toBe('copy')
  })

  it('pastes with Ctrl+V and Ctrl+Shift+V, and ignores other keys', () => {
    expect(terminalKey(key('v'), false, false)).toBe('paste')
    expect(terminalKey(key('V', { shiftKey: true }), false, false)).toBe('paste')
    expect(terminalKey(key('v', { ctrlKey: false }), false, false)).toBeNull()
    expect(terminalKey(key('v', { altKey: true }), false, false)).toBeNull()
    expect(terminalKey(key('r'), true, false)).toBeNull()
  })
})
