import { describe, it, expect } from 'vitest'
import { useStore } from '../src/renderer/src/store'
import { toggleTerminal, terminalShown } from '../src/renderer/src/components/PaneToggle'

const state = () => ({ rightOpen: useStore.getState().rightOpen, bottomOpen: useStore.getState().bottomOpen })

describe('toggleTerminal', () => {
  it('hides a showing terminal and leaves Details open', () => {
    useStore.getState().set({ rightOpen: true, bottomOpen: true })
    toggleTerminal()
    expect(state()).toEqual({ rightOpen: true, bottomOpen: false })
  })
  it('shows a folded terminal', () => {
    useStore.getState().set({ rightOpen: true, bottomOpen: false })
    toggleTerminal()
    expect(state()).toEqual({ rightOpen: true, bottomOpen: true })
  })
  it('opens Details with the terminal showing when Details is closed', () => {
    for (const bottomOpen of [true, false]) {
      useStore.getState().set({ rightOpen: false, bottomOpen })
      toggleTerminal()
      expect(state()).toEqual({ rightOpen: true, bottomOpen: true })
      expect(terminalShown(useStore.getState())).toBe(true)
    }
  })
})
