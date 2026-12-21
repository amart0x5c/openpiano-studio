import type { Note } from './score'
import type { Target } from './practice'

export type Played = { at: number; pitch: number; bar: number; held?: number }
export type Issue =
  | { kind: 'extra'; pitch: number }
  | { kind: 'missed'; note: Note }
  | { kind: 'short' | 'long'; note: Note; actual: number; expected: number }
  | { kind: 'early' | 'late'; note: Note; ms: number }
export type Report = {
  total: number
  durationErrors: number
  measured: number
  acoustic: boolean
  correct: number
  missed: number
  extra: number
  mistimed: number
  bars: { bar: number; issues: Issue[] }[]
}

export const onTimeMs = 150
const nearbyMs = 350

// Leave room for articulation while still rejecting a tap on a short note.
export function holdTolerance(ms: number) {
  return Math.min(250, ms * 0.45, Math.max(100, ms * 0.2))
}

type Match = {
  key: number
  target: number
  delta: number
  correct: number
  count: number
  error: number
  previous?: Match
}

function better(a?: Match, b?: Match) {
  if (!a || !b) return a ?? b
  if (a.correct !== b.correct) return a.correct > b.correct ? a : b
  if (a.count !== b.count) return a.count > b.count ? a : b
  return a.error <= b.error ? a : b
}

// Repeated pitches must stay in order. A nearest-only match can steal the next
// note of a fast run. Keep the best path ending at each nearby target.
function matchPitch(expected: number[], keys: number[], played: Played[], msPerBeat: number) {
  const paths: (Match | undefined)[] = []
  let start = 0
  let past: Match | undefined
  for (const key of keys) {
    const at = played[key].at
    while (start < expected.length && (at - expected[start]) * msPerBeat > nearbyMs + 1e-6) {
      past = better(past, paths[start++])
    }
    let previous: Match | undefined = past
    for (let target = start; target < expected.length; target++) {
      const delta = (at - expected[target]) * msPerBeat
      if (delta < -nearbyMs - 1e-6) break
      // Only an earlier key may precede this one.
      const old = paths[target]
      paths[target] = better(old, {
        key,
        target,
        delta,
        previous,
        correct: (previous?.correct ?? 0) + Number(Math.abs(delta) <= onTimeMs + 1e-6),
        count: (previous?.count ?? 0) + 1,
        error: (previous?.error ?? 0) + Math.abs(delta),
      })
      previous = better(previous, old)
    }
  }
  for (; start < expected.length; start++) past = better(past, paths[start])
  return past
}

export function assess(groups: Target[], played: Played[], bpm: number): Report {
  const expected = groups.flatMap((g) =>
    g.notes.map((note) => ({ at: g.at, note, hold: g.holds?.get(note.midi) })),
  )
  const byPitch = new Map<number, { notes: number[]; keys: number[] }>()
  expected.forEach(({ note }, i) => {
    if (!byPitch.has(note.midi)) byPitch.set(note.midi, { notes: [], keys: [] })
    byPitch.get(note.midi)!.notes.push(i)
  })
  const ordered = [...played].sort((a, b) => a.at - b.at)
  ordered.forEach(({ pitch }, key) => byPitch.get(pitch)?.keys.push(key))
  const used = new Set<number>()
  const matches = new Map<number, Match>()
  for (const { notes, keys } of byPitch.values()) {
    let match = matchPitch(
      notes.map((i) => expected[i].at),
      keys,
      ordered,
      60000 / bpm,
    )
    while (match) {
      used.add(match.key)
      matches.set(notes[match.target], match)
      match = match.previous
    }
  }
  const bars = new Map<number, Issue[]>()
  const report: Report = {
    total: expected.length,
    durationErrors: 0,
    measured: 0,
    acoustic: played.some((key) => key.held === undefined),
    correct: 0,
    missed: 0,
    extra: 0,
    mistimed: 0,
    bars: [],
  }
  function add(bar: number, issue: Issue) {
    const list = bars.get(bar) ?? []
    list.push(issue)
    bars.set(bar, list)
  }
  expected.forEach(({ note, hold }, i) => {
    const match = matches.get(i)
    if (!match) {
      report.missed++
      add(note.bar, { kind: 'missed', note })
      return
    }
    const { delta, key } = match
    const onTime = Math.abs(delta) <= onTimeMs + 1e-6
    if (!onTime) {
      report.mistimed++
      add(note.bar, {
        kind: delta < 0 ? 'early' : 'late',
        note,
        ms: Math.round(Math.abs(delta)),
      })
    }
    const held = ordered[key].held
    if (held !== undefined && hold !== undefined) {
      report.measured++
      const expectedMs = (hold * 60000) / bpm
      const actualMs = (held * 60000) / bpm
      const diff = actualMs - expectedMs
      const detached =
        !note.tieStart && note.marks?.some((m) => m === 'staccato' || m === 'staccatissimo')
      // Detached notes may be played even shorter than the playback model.
      if (Math.abs(diff) > holdTolerance(expectedMs) + 1e-6 && !(detached && diff < 0)) {
        report.durationErrors++
        add(note.bar, {
          kind: diff < 0 ? 'short' : 'long',
          note,
          actual: Math.round(actualMs),
          expected: Math.round(expectedMs),
        })
        return
      }
    }
    if (onTime) report.correct++
  })
  ordered.forEach(({ pitch, bar }, i) => {
    if (!used.has(i)) {
      report.extra++
      add(bar, { kind: 'extra', pitch })
    }
  })
  report.bars = Array.from(bars, ([bar, issues]) => ({ bar, issues })).sort((a, b) => a.bar - b.bar)
  return report
}
