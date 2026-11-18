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
