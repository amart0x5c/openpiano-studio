import type { Note } from './score'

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

export function makeCursor(notes: Note[]) {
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
  function pause(beat: number) {
    // A release can change a chord without a new attack. Preserve exactly what
    // was sounding. During a rest go back to the last audible group.
    const index = indexAt(frames, beat)
    const current = frames[index]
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
