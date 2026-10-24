import { expect, test } from 'vitest'
import { makeCursor } from '../src/renderer/src/music/cursor'
import type { Note } from '../src/renderer/src/music/score'

function note(midi: number, start: number, length: number, staff = 1): Note {
  return {
    midi,
    start,
    length,
    staff,
    id: String(midi) + '-' + start,
    voice: '1',
    tieStart: false,
    tieStop: false,
    step: 0,
    octave: 4,
    bar: 1,
    alter: 0,
  }
}
const bass = note(48, 1, 4, 2)
const chord = [note(60, 1, 1), note(64, 1, 1)]
const melody = note(67, 2, 1)
const last = note(72, 7, 0.5)
const cursor = makeCursor([bass, ...chord, melody, last])

test('pause freezes the entire sounding chord, then a held bass after the melody ends', () => {
  expect(cursor.pause(1.93).notes).toEqual([bass, ...chord])
  expect(cursor.pause(2.4)).toEqual({ at: 2, notes: [melody, bass] })
  expect(cursor.pause(3.5)).toEqual({ at: 3, notes: [bass] })
  expect(cursor.sounding(3.5)).toEqual([bass])
  expect(cursor.sounding(6)).toEqual([])
  expect(cursor.pause(6).notes).toEqual([bass])
})
test('seeking and stepping land on distinct written onsets, including endpoints', () => {
  expect(cursor.pause(0).at).toBe(1)
  expect(cursor.nearest(0).at).toBe(1)
  expect(cursor.nearest(1.75).at).toBe(2)
  expect(cursor.nearest(8).notes).toEqual([last])
  expect(cursor.step(1, -1)).toBeUndefined()
  expect(cursor.step(1, 1).at).toBe(2)
  expect(cursor.step(3, -1).at).toBe(2)
  expect(cursor.step(2, 1).at).toBe(7)
  expect(cursor.step(7, 1)).toBeUndefined()
})
test('close fractional beats coalesce across voices while repeated pitches stay distinct', () => {
  const c = makeCursor([note(60, 0.1 + 0.2, 0.3), note(65, 0.3, 0.3), note(60, 0.6, 1)])
  expect(c.starts).toHaveLength(2)
  expect(c.sounding(0.3)).toHaveLength(2)
  expect(c.sounding(0.6)).toHaveLength(1)
  expect(c.pause(1).at).toBe(0.6)
  expect(makeCursor([]).pause(1)).toBeUndefined()
})
