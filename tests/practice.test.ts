import { assess } from '../src/renderer/src/music/performance'
import { expect, test } from 'vitest'
import type { Note } from '../src/renderer/src/music/score'
import { Attempt, targets, keyOffset } from '../src/renderer/src/music/practice'
import { keyLayout } from '../src/renderer/src/music/keyboard'

function note(midi: number, start: number, staff = 1): Note {
  return {
    id: [staff, start, midi].join('-'),
    midi,
    start,
    length: 1,
    bar: 1,
    staff,
    voice: '1',
    octave: 4,
    step: 0,
    alter: 0,
    tieStart: false,
    tieStop: false,
  }
}
const notes = [
  { ...note(60, 0), tieStart: true },
  note(60, 0, 2),
  note(64, 0),
  { ...note(60, 1), tieStop: true },
  note(67, 1),
  note(67, 2),
]
const groups = targets(notes, { start: 0, end: 3 })

test('a unison is one key and a tie does not add another attack', () => {
  expect(groups.map((g) => g.notes.map((n) => n.midi))).toEqual([[60, 64], [67], [67]])
  expect(targets(notes, { start: 1, end: 2 })[0].notes.map((n) => n.midi)).toEqual([60, 67])
})
test('wait for the complete chord in any order, preserving hits after an error', () => {
  const run = new Attempt(groups, false)
  expect(run.move(12, 0)).toBe(0)
  expect(run.press(64, 0, 0)).toBe(true)
  expect(run.press(63, 0, 0)).toBe(false)
  expect(run.matched).toEqual([64])
  expect(run.press(60, 0, 0)).toBe(true)
  expect(run.move(12, 0)).toBe(1)
  expect(run.press(67, 1, 0)).toBe(true)
  expect(run.next.at).toBe(2)
  expect(run.result).toEqual({ correct: 3, wrong: 1, missed: 0 })
  expect(run.perfect).toBe(false)
})
test('timed practice allows early and late attacks and charges only unmatched keys', () => {
  const run = new Attempt(groups, true)
  expect(run.press(64, 0.15, 0.15)).toBe(true)
  expect(run.press(67, 0.7, 0.15)).toBe(false)
  expect(run.press(67, 0.86, 0.15)).toBe(true)
  expect(run.move(3, 0.15)).toBe(3)
  expect(run.result).toEqual({ correct: 2, wrong: 1, missed: 2 })
})
test('the same pitch on consecutive beats needs two attacks', () => {
  const run = new Attempt(groups, true)
  for (const pitch of [60, 64]) run.press(pitch, 0, 0.15)
  run.press(67, 1, 0.15)
  expect(run.perfect).toBe(false)
  run.press(67, 2, 0.15)
  expect(run.perfect).toBe(true)
})
test('computer piano positions include accidentals and leave transport keys free', () => {
  expect([...'AWSEDFTGYHUJK'].map((l) => keyOffset('Key' + l))).toEqual(
    Array.from({ length: 13 }, (_, i) => i),
  )
  for (const code of ['KeyZ', 'KeyX', 'Space', 'ArrowLeft', 'Digit2', 'ControlLeft'])
    expect(keyOffset(code)).toBe(-1)
})
test('roll and keyboard geometry keep black keys centred on white boundaries', () => {
  const layout = keyLayout(48, 72, true)
  expect(layout).toHaveLength(88)
  expect(layout[0].x).toBe(0)
  expect(layout.at(-1)!.x + layout.at(-1)!.w).toBeCloseTo(1)
  for (const k of layout.filter((k) => k.black))
    expect(k.x + k.w / 2).toBeCloseTo(layout[k.pitch - 21 + 1].x)
})

test('a missed attack inside an overlapping timing window does not block the next chord', () => {
  const fast = targets([note(60, 0), note(62, 0.125), note(65, 0.125), note(62, 0.25)], {
    start: 0,
    end: 1,
  })
  const run = new Attempt(fast, true)
  expect(run.press(65, 0.12, 0.15)).toBe(true)
  expect(run.press(62, 0.13, 0.15)).toBe(true)
  expect(run.press(62, 0.25, 0.15)).toBe(true)
  expect(run.result).toEqual({ correct: 3, wrong: 0, missed: 1 })
})

test('performance counts each chord key once, including ties and shared pitches', () => {
  const played = [64, 60, 60].map((pitch) => ({ pitch, at: 0, bar: 1 }))
  const report = assess(groups, played, 60)
  expect(report).toMatchObject({ correct: 2, missed: 2, extra: 1, mistimed: 0 })
  expect(report.bars[0].issues.map((i) => i.kind)).toEqual(['missed', 'missed', 'extra'])
})

test('timing uses milliseconds at the chosen speed and assigns errors to their bars', () => {
  const sequence = [0, 2, 4, 6].map((at, i) => ({ at, notes: [{ ...note(60, at), bar: i + 1 }] }))
  const report = assess(
    sequence,
    [0.3, 1.6, 4.7, 6.8].map((at, i) => ({ pitch: 60, at, bar: i + 1 })),
    120,
  )
  expect(report).toMatchObject({ correct: 1, mistimed: 2, missed: 1, extra: 1 })
  expect(report.bars.map((b) => b.bar)).toEqual([2, 3, 4])
  expect(report.bars[0].issues[0]).toMatchObject({ kind: 'early', ms: 200 })
  expect(report.bars[1].issues[0]).toMatchObject({ kind: 'late', ms: 350 })
  expect(report.bars[2].issues.map((i) => i.kind)).toEqual(['missed', 'extra'])
})

test('a duplicate does not steal an exact repeated pitch, even with delayed input', () => {
  const repeated = [0, 0.25].map((at) => ({ at, notes: [note(60, at)] }))
  const report = assess(
    repeated,
    [0.25, 0.12, 0].map((at) => ({ pitch: 60, at, bar: 1 })),
    60,
  )
  expect(report).toMatchObject({ correct: 2, mistimed: 0, missed: 0, extra: 1 })
  expect(assess(repeated, [], 60)).toMatchObject({ correct: 0, missed: 2, extra: 0 })
})

test('fast repeated keys keep their order across overlapping timing windows', () => {
  const repeated = [0, 0.2].map((at) => ({ at, notes: [note(60, at)] }))
  const strikes = [0.11, 0.31].map((at) => ({ pitch: 60, at, bar: 1 }))
  expect(assess(repeated, strikes, 60)).toMatchObject({
    correct: 2,
    mistimed: 0,
    missed: 0,
    extra: 0,
  })
})

const physical = (pitch: number, held: number, at = 0) => ({ pitch, at, bar: 1, held })
const part = { start: 0, end: 6 }
const elapsed = (at: number) => at
test('hold tolerance tracks duration, speed and very short notes without accepting taps', () => {
  const quarter = targets([note(60, 0)], part, elapsed)
  const check = (held: number, bpm: number) => assess(quarter, [physical(60, held)], bpm)
  expect(check(0.8, 120).correct).toBe(1)
  expect(check(1.2, 120).correct).toBe(1)
  expect(check(0.79, 120)).toMatchObject({ correct: 0, durationErrors: 1, measured: 1 })
  expect(check(1.21, 120).bars[0].issues[0]).toMatchObject({
    kind: 'long',
    actual: 605,
    expected: 500,
  })
  expect(check(0.85, 30).durationErrors).toBe(1)
  expect(check(0.875, 30).correct).toBe(1)
  const short = targets([{ ...note(60, 0), length: 0.125 }], part, elapsed)
  expect(assess(short, [physical(60, 0.005)], 120).durationErrors).toBe(1)
})
test('a held chord grades each key independently and combines ties and unisons', () => {
  const plan = targets(notes, part, elapsed)
  const r = assess(plan, [physical(64, 1), physical(60, 0.1)], 60)
  expect(r).toMatchObject({ correct: 1, measured: 2, durationErrors: 1, missed: 2 })
  expect(r.bars[0].issues[0]).toMatchObject({ kind: 'short', actual: 100, expected: 2000 })
  expect(assess(plan, [physical(60, 2)], 60).durationErrors).toBe(0)
})
test('detached notes allow short releases and held notes respect fermata time', () => {
  const detached = targets([{ ...note(60, 0), marks: ['staccato'] }], part, elapsed)
  expect(assess(detached, [physical(60, 0.15)], 60).correct).toBe(1)
  expect(assess(detached, [physical(60, 1)], 60).durationErrors).toBe(1)
  const fermata = targets([note(60, 0)], part, (at) => (at === 0 ? 0 : at + 0.5))
  expect(assess(fermata, [physical(60, 1)], 60).durationErrors).toBe(1)
  expect(assess(fermata, [physical(60, 1.5)], 60).correct).toBe(1)
})
test('timing and hold errors are separate and microphone input has no invented release', () => {
  const plan = targets([note(60, 0)], part, elapsed)
  const result = assess(plan, [physical(60, 0.05, 0.2)], 60)
  expect(result).toMatchObject({ total: 1, correct: 0, mistimed: 1, durationErrors: 1 })
  expect(assess(plan, [{ pitch: 60, bar: 1, at: 0 }], 60)).toMatchObject({
    correct: 1,
    measured: 0,
    acoustic: true,
    durationErrors: 0,
  })
})
