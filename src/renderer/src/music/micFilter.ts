export type MicProfile = {
  sensitivity: number
  calibratedLevel?: number
}

export const defaultProfile: MicProfile = { sensitivity: 50 }

export function thresholds({ sensitivity, calibratedLevel }: MicProfile) {
  // Adjust audio level and pitch certainty together. PitchPlease can assign a
  // near-certain pitch to an extremely quiet signal, even in an empty room.
  const adjustment = (50 - sensitivity) / 50
  return {
    level: (calibratedLevel ?? 0.006) * 4 ** adjustment,
    confidence: 0.8 + 0.13 * adjustment,
  }
}

export function rms(samples: Float32Array) {
  let energy = 0
  for (const sample of samples) energy += sample * sample
  return Math.sqrt(energy / samples.length)
}

function percentile(values: number[], fraction: number) {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length * fraction)]
}

// Measure the upper end of normal room noise and typical strong piano frames.
// A single click during either step should not set the gate for the whole session.
export function calibrate(quiet: number[], piano: number[]): MicProfile | undefined {
  if (quiet.length < 20 || piano.length < 6) return
  const noise = percentile(quiet, 0.9)
  const signal = percentile(piano, 0.75)
  if (signal < Math.max(0.0005, noise * 4)) return
  const level = Math.min(signal * 0.45, Math.max(noise * 3, signal * 0.12))
  return { sensitivity: 50, calibratedLevel: level }
}

// Semitone offsets of the second through eighth harmonics. A weaker upper
// partial needs more evidence only when the lower pitch clearly dominates.
// Comparable probabilities still allow octaves and extended chords.
const harmonics = [12, 19, 24, 28, 31, 34, 36]
function convincing(probs: Float32Array, i: number, confidence: number) {
  const pitch = probs[i]
  if (pitch < confidence) return false
  for (const interval of harmonics) {
    if (interval > i) break
    if (probs[i - interval] > pitch + 0.07) return pitch >= Math.min(0.96, confidence + 0.13)
  }
  return true
}

type Events = {
  change: (held: Set<number>) => void
  attack: (key: number, delayMs: number) => void
}

// Each piano frame covers A0 through C8. Confirm three successive frames,
// then release at a lower threshold to avoid retriggering decaying tones.
export class PianoTracker {
  private held = new Set<number>()
  private changes = new Uint8Array(88)
  private since = new Float64Array(88)
  private limits = thresholds(defaultProfile)

  configure(profile: MicProfile) {
    this.limits = thresholds(profile)
    this.changes.fill(0)
  }

  step(probs: Float32Array, level: number, time: number, now: number, listener: Events) {
    let changed = false
    const { level: gate, confidence } = this.limits
    for (let i = 0; i < 88; i++) {
      const key = i + 21
      const down = this.held.has(key)
      const transition = down
        ? level < gate * 0.5 || probs[i] < 0.36
        : level >= gate && convincing(probs, i, confidence)
      if (!transition) {
        this.changes[i] = 0
        continue
      }
      if (!this.changes[i]) this.since[i] = time
      if (++this.changes[i] < 3) continue
      this.changes[i] = 0
      if (down) this.held.delete(key)
      else {
        this.held.add(key)
        listener.attack(key, Math.max(0, now - this.since[i]) * 1000)
      }
      changed = true
    }
    if (changed) listener.change(new Set(this.held))
  }
}
