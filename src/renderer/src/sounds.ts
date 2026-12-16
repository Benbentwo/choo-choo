import type { AlertSound } from '@shared/sounds'
import { isTrainSound } from '@shared/sounds'

/**
 * Train sounds made with Web Audio, so nothing is recorded or bundled. Each is under two seconds and
 * plays at a modest volume: they're there to get your attention, not to startle you.
 */

let ctx: AudioContext | null = null
const audio = (): AudioContext => {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

/** A gain node with an attack/hold/release envelope, feeding `out`. */
function envelope(ac: BaseAudioContext, out: AudioNode, t: number, peak: number, attack: number, hold: number, release: number): GainNode {
  const g = ac.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(peak, t + attack)
  g.gain.setValueAtTime(peak, t + attack + hold)
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + release)
  g.connect(out)
  return g
}

function noise(ac: BaseAudioContext, seconds: number): AudioBufferSourceNode {
  const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * seconds), ac.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const src = ac.createBufferSource()
  src.buffer = buf
  return src
}

/** A chord whistle: a few close pitches that slide up as the steam opens, with a breath of noise. */
function whistle(ac: BaseAudioContext, out: AudioNode, t: number, length = 0.9, peak = 0.12) {
  for (const f of [587, 698, 880]) {
    const g = envelope(ac, out, t, peak / 3, 0.08, length, 0.25)
    for (const [mult, amp] of [[1, 1], [2, 0.25], [3, 0.08]] as const) {
      const o = ac.createOscillator()
      const og = ac.createGain()
      og.gain.value = amp
      o.frequency.setValueAtTime(f * mult * 0.94, t)
      o.frequency.exponentialRampToValueAtTime(f * mult, t + 0.12)
      o.connect(og).connect(g)
      o.start(t)
      o.stop(t + length + 0.4)
    }
  }
  const n = noise(ac, length + 0.4)
  const bp = ac.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = 2400
  bp.Q.value = 1.5
  n.connect(bp).connect(envelope(ac, out, t, peak * 0.25, 0.05, length, 0.2))
  n.start(t)
}

/** A short steam chuff: a burst of low, filtered noise. */
function chuff(ac: BaseAudioContext, out: AudioNode, t: number, peak: number) {
  const n = noise(ac, 0.3)
  const lp = ac.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(1800, t)
  lp.frequency.exponentialRampToValueAtTime(400, t + 0.2)
  n.connect(lp).connect(envelope(ac, out, t, peak, 0.01, 0.03, 0.18))
  n.start(t)
}

/** A diesel horn: a three-note chord of buzzy tones, softened by a low-pass filter. */
function horn(ac: BaseAudioContext, out: AudioNode, t: number) {
  const lp = ac.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 1500
  lp.connect(out)
  for (const f of [311, 370, 466]) {
    const g = envelope(ac, lp, t, 0.035, 0.05, 0.75, 0.2)
    for (const detune of [-6, 6]) {
      const o = ac.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = f
      o.detune.value = detune
      o.connect(g)
      o.start(t)
      o.stop(t + 1.1)
    }
  }
}

/** A struck metal bell: inharmonic partials that ring out. */
function ding(ac: BaseAudioContext, out: AudioNode, t: number, f: number, peak: number, ring = 0.6) {
  for (const [mult, amp] of [[1, 1], [2.76, 0.45], [5.4, 0.2], [8.9, 0.08]] as const) {
    const o = ac.createOscillator()
    o.frequency.value = f * mult
    o.connect(envelope(ac, out, t, peak * amp, 0.003, 0, ring / mult ** 0.3))
    o.start(t)
    o.stop(t + ring + 0.1)
  }
}

/** Plays a train sound. "system" and "none" make no sound here: the notification handles those. */
export function playSound(sound: AlertSound): void {
  if (!isTrainSound(sound)) return
  try {
    const ac = audio()
    const out = ac.createGain()
    out.gain.value = 0.9
    out.connect(ac.destination)
    scheduleSound(sound, ac, out, ac.currentTime + 0.02)
  } catch {
    /* no audio device */
  }
}

/** Schedules `sound` on `ac` at time `t`, into `out`. Works on an OfflineAudioContext too, for rendering one to a file. */
export function scheduleSound(sound: Exclude<AlertSound, 'system' | 'none'>, ac: BaseAudioContext, out: AudioNode, t: number): void {
  switch (sound) {
    case 'whistle':
      return whistle(ac, out, t)
    case 'chuff':
      for (let i = 0; i < 4; i++) chuff(ac, out, t + i * 0.17, i % 2 ? 0.18 : 0.26)
      return whistle(ac, out, t + 0.75, 0.45, 0.1)
    case 'horn':
      return horn(ac, out, t)
    case 'bell':
      for (let i = 0; i < 4; i++) ding(ac, out, t + i * 0.33, 880, 0.12)
      return
    case 'chime':
      ding(ac, out, t, 659, 0.14, 1.2)
      return ding(ac, out, t + 0.45, 523, 0.14, 1.4)
  }
}
