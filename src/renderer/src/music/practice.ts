import { keyEnd } from './expression'
import { attacks, type Note, type Span } from './score'

export type Target = { at: number; notes: Note[]; holds?: Map<number, number> }
const epsilon = 1e-6

// A tied continuation and a pitch shared by both staves each need only one attack.
export function targets(notes: Note[], range: Span, elapsed?: (at: number) => number) {
  const groups: Target[] = []
  for (const event of attacks(notes, range)) {
    const { note, at } = event
    let group = groups.at(-1)
    if (!group || Math.abs(group.at - at) > epsilon) {
      group = { at, notes: [] }
      groups.push(group)
    }
    if (!group.notes.some((n) => n.midi === note.midi)) group.notes.push(note)
    if (elapsed) {
      // Shared pitches need one key held until the longer voice ends.
      const holds = (group.holds ??= new Map())
      const length = elapsed(keyEnd(event)) - elapsed(at)
      holds.set(note.midi, Math.max(holds.get(note.midi) ?? 0, length))
    }
  }
  return groups
}

export type Result = { correct: number; wrong: number; missed: number }
export const emptyResult: Result = { correct: 0, wrong: 0, missed: 0 }

// Each attack can satisfy exactly one target. The clock uses elapsed quarter
// notes (including fermatas), so changing speed never shifts a written onset.
export class Attempt {
  result = { ...emptyResult }
  private index = 0
  private hits = new Set<number>()
  constructor(
    readonly groups: Target[],
    readonly timed: boolean,
  ) {}
  get next() {
    return this.groups[this.index]
  }
  get matched() {
    return [...this.hits]
  }
  get perfect() {
    return !this.next && this.result.correct > 0 && !this.result.wrong && !this.result.missed
  }
  private advance() {
    this.result.missed += this.next.notes.length - this.hits.size
    this.index++
    this.hits.clear()
  }
  move(time: number, tolerance: number) {
    if (!this.timed) return this.next ? Math.min(time, this.next.at) : time
    while (this.next && this.next.at + tolerance < time - epsilon) {
      this.advance()
    }
    return time
  }
  press(pitch: number, time: number, tolerance: number) {
    this.move(time, tolerance)
    if (this.timed) {
      // At fast tempos several attack windows can overlap. A skipped pitch
      // must not turn the next on-time attack into an extra note.
      let best = this.index
      let distance = Infinity
      for (let i = this.index; i < this.groups.length; i++) {
        const candidate = this.groups[i]
        if (candidate.at > time + tolerance + epsilon) break
        if (i === this.index && this.hits.has(pitch)) continue
        const delta = Math.abs(candidate.at - time)
        if (delta < distance && candidate.notes.some((n) => n.midi === pitch)) {
          best = i
          distance = delta
        }
      }
      while (this.index < best) this.advance()
    }
    const group = this.next
    if (
      group &&
      (!this.timed || group.at - time <= tolerance + epsilon) &&
      group.notes.some((n) => n.midi === pitch) &&
      !this.hits.has(pitch)
    ) {
      this.hits.add(pitch)
      this.result.correct++
      if (this.hits.size === group.notes.length) this.advance()
      return true
    }
    this.result.wrong++
    return false
  }
}

// White keys on the home row with sharps on the row above. Codes refer to
// physical positions regardless of the active input language.
export const pianoLetters = 'AWSEDFTGYHUJK'
export function keyOffset(code: string) {
  return /^Key[A-Z]$/.test(code) ? pianoLetters.indexOf(code.slice(3)) : -1
}
