import { describe, it, expect } from 'vitest'
import { ALERT_SOUNDS, alertSound, isTrainSound } from '../src/shared/sounds'

describe('alert sounds', () => {
  it('defaults to the system sound for both alerts', () => {
    expect(alertSound({}, 'done')).toBe('system')
    expect(alertSound({}, 'ask')).toBe('system')
  })
  it('uses the sound picked for each kind of alert', () => {
    const s = { soundDone: 'whistle' as const, soundAsk: 'bell' as const }
    expect(alertSound(s, 'done')).toBe('whistle')
    expect(alertSound(s, 'ask')).toBe('bell')
  })
  it('counts only the synthesized sounds as train sounds', () => {
    expect(ALERT_SOUNDS.filter((s) => isTrainSound(s.id)).map((s) => s.id).sort()).toEqual(['bell', 'chime', 'chuff', 'horn', 'whistle'])
    expect(isTrainSound(undefined)).toBe(false)
  })
})
