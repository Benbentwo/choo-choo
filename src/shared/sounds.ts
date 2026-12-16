/**
 * Alert sounds for an agent finishing or needing you (issue #142). "system" is the OS notification
 * sound that comes with the notification; the rest are train sounds the app synthesizes itself
 * (renderer/src/sounds.ts), so no audio files ship with it.
 */
export type AlertSound = 'system' | 'none' | 'whistle' | 'horn' | 'bell' | 'chime' | 'chuff'

export const ALERT_SOUNDS: { id: AlertSound; label: string }[] = [
  { id: 'system', label: 'System notification sound' },
  { id: 'whistle', label: 'Steam whistle' },
  { id: 'chuff', label: 'Choo choo' },
  { id: 'horn', label: 'Diesel horn' },
  { id: 'bell', label: 'Crossing bell' },
  { id: 'chime', label: 'Station chime' },
  { id: 'none', label: 'No sound' }
]

/** The train sounds: the ones the app plays itself rather than leaving to the notification. */
export const isTrainSound = (s: AlertSound | undefined): s is Exclude<AlertSound, 'system' | 'none'> => !!s && s !== 'system' && s !== 'none'

/** Which setting's sound an alert uses: a finished turn, or a question or permission request. */
export type AlertKind = 'done' | 'ask'

export const alertSound = (settings: { soundDone?: AlertSound; soundAsk?: AlertSound }, kind: AlertKind): AlertSound =>
  (kind === 'done' ? settings.soundDone : settings.soundAsk) ?? 'system'
