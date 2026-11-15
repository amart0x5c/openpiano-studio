import type { Note, Rest } from './score'

const epsilon = 1e-7
const silence: Note[] = []
type Frame = { at: number; notes: Note[] }

// The last boundary at or before a beat. Keep written time, even with uneven rhythms.
function indexAt(events: Frame[], beat: number) {
  let lo = 0,
    hi = events.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (events[mid].at <= beat + epsilon) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

export function makeCursor(notes: Note[], rests: Rest[] = []) {
  const changes = notes
    .flatMap((note) => [
      { at: note.start, note, down: true },
      { at: note.start + note.length, note, down: false },
    ])
    .sort((a, b) => a.at - b.at)
  const held = new Set<Note>()
  const frames: Frame[] = []
  const starts: Frame[] = []
  for (let i = 0; i < changes.length;) {
    const at = changes[i].at
    const fresh: Note[] = []
    while (i < changes.length && changes[i].at <= at + epsilon) {
      const { note, down } = changes[i++]
      if (down) fresh.push(note)
      else held.delete(note)
    }
    // New notes come first so scrolling follows the melody over a sustained bass.
    const frame = { at, notes: [...fresh, ...held] }
    frames.push(frame)
    if (fresh.length) starts.push(frame)
    for (const note of fresh) held.add(note)
  }

  function sounding(beat: number) {
    return frames[indexAt(frames, beat)]?.notes ?? silence
  }
  // Explicitly selected rests are navigation targets, including silence at
  // either end of a passage. They never add keys to the sounding frames.
  if (rests.length) {
    const times = new Set(starts.map((s) => s.at))
    for (const rest of rests) {
      if (times.has(rest.start)) continue
      starts.push({ at: rest.start, notes: sounding(rest.start) })
      times.add(rest.start)
    }
    starts.sort((a, b) => a.at - b.at)
  }
  function pause(beat: number) {
    // A release can change a chord without a new attack. Preserve exactly what
    // was sounding. During a rest go back to the last audible group.
    const index = indexAt(frames, beat)
    const current = frames[index]
    if (!current?.notes.length && rests.length) {
      const rest = rests.findLast((r) => r.start <= beat + epsilon && r.start + r.length > beat)
      if (rest) return { at: rest.start, notes: silence }
    }
    return (current?.notes.length ? current : frames[index - 1]) ?? starts[0]
  }
  function nearest(beat: number) {
    const index = indexAt(starts, beat)
    const a = starts[index],
      b = starts[index + 1]
    if (!a) return b
    return b && b.at - beat < beat - a.at ? b : a
  }
  function step(beat: number, dir: -1 | 1) {
    const index = indexAt(starts, beat)
    if (dir === 1) return starts[index + 1]
    return starts[starts[index]?.at >= beat - epsilon ? index - 1 : index]
  }
  return { starts, sounding, pause, nearest, step }
}
