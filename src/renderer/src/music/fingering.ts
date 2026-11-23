import type { FingeringKey, StaffChoice } from '../../../shared/studio'
import { attacks, type Note, type Score } from './score'

export type Fingering = ReadonlyMap<Note, number>

// Voices in unison share one physical key. Tied notes use one continuous press.
// Work in score time so changing playback speed never changes the fingering.
export function fingerInputs(score: Score, printed?: Fingering) {
  const ms = (beat: number) => Math.round((beat * 60000) / score.tempo)
  const keys: FingeringKey[] = []
  const members: Note[][] = []
  const positions = new Map<string, number>()
  for (const { note, at, length, continuations = [] } of attacks(score.notes, {
    start: 0,
    end: score.duration,
  })) {
    const { staff, midi } = note
    if (midi < 21 || midi > 108 || (staff !== 1 && staff !== 2)) continue
    const start = ms(at)
    const id = [start, staff, midi].join(':')
    let i = positions.get(id)
    if (i === undefined) {
      i = keys.length
      positions.set(id, i)
      keys.push([midi, staff, start, 0, 0])
      members.push([])
    }
    members[i].push(note, ...continuations)
    keys[i][3] = Math.max(1, keys[i][3], ms(at + length) - start)
    const fixed = note.finger ?? printed?.get(note) ?? 0
    if (Number.isInteger(fixed) && fixed >= 1 && fixed <= 5) keys[i][4] ||= fixed
  }
  return { keys, members }
}

export async function suggestFingers(score: Score, printed?: Fingering) {
  const { keys, members } = fingerInputs(score, printed)
  const result = await window.studio.fingering(keys)
  const fingers = new Map<Note, number>()
  result.forEach((f, i) => {
    if (f) for (const n of members[i]) fingers.set(n, f)
  })
  return fingers
}

export function filterFingers(fingers: Fingering, side: StaffChoice): Fingering {
  if (!side) return fingers
  const shown = new Map<Note, number>()
  for (const [n, f] of fingers) {
    if (side === n.staff) shown.set(n, f)
  }
  return shown
}
