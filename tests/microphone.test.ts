import { expect, test } from 'vitest'
import {
  PianoTracker,
  calibrate,
  thresholds,
  defaultProfile,
  rms,
} from '../src/renderer/src/music/micFilter'

function piano() {
  const tracker = new PianoTracker()
  const attacks: number[] = []
  const frames: number[][] = []
  const delays: number[] = []
  let time = 0
  function step(keys: number[], probability = 0.9, level = 0.1, partials: [number, number][] = []) {
    const frame = new Float32Array(88)
    for (const key of keys) frame[key - 21] = probability
    for (const [key, p] of partials) frame[key - 21] = p
    tracker.step(frame, level, time, time + 0.04, {
      attack: (key, age) => {
        attacks.push(key)
        delays.push(age)
      },
      change: (keys) => frames.push([...keys]),
    })
    time += 0.012
  }
  return { step, attacks, frames, delays, tracker }
}
test('a noisy frame or weak pitch cannot earn or lose points', () => {
  const { step, attacks, frames } = piano()
  step([59])
  step([59])
  step([59], 0.58)
  step([59], 0.57)
  step([])
  expect(attacks).toEqual([])
  expect(frames).toEqual([])
})
test('a chord counts once including the first and last keys, with the original attack time', () => {
  const { step, attacks, frames, delays } = piano()
  const keys = [21, 60, 64, 108]
  step(keys)
  step(keys)
  step(keys)
  step(keys, 0.4)
  step([])
  step([])
  step(keys)
  step(keys)
  expect(attacks).toEqual(keys)
  expect(frames).toEqual([keys])
  expect(delays[0]).toBeCloseTo(64)
})
test('a repeated key needs a release and can restart while the other note continues', () => {
  const { step, attacks, frames } = piano()
  for (let i = 0; i < 3; i++) step([60, 64])
  for (let i = 0; i < 3; i++) step([60])
  for (let i = 0; i < 3; i++) step([60, 64])
  for (let i = 0; i < 3; i++) step([])
  expect(attacks).toEqual([60, 64, 64])
  expect(frames).toEqual([[60, 64], [60], [60, 64], []])
})

test('near-certain pitches below the gate are ignored, and fading notes release', () => {
  const { step, attacks, frames } = piano()
  for (let i = 0; i < 10; i++) step([60], 0.999, 0.002)
  expect(attacks).toEqual([])
  for (let i = 0; i < 3; i++) step([60], 0.999, 0.03)
  for (let i = 0; i < 3; i++) step([60], 0.999, 0.004)
  expect(frames).toEqual([[60]])
  for (let i = 0; i < 3; i++) step([60], 0.999, 0.002)
  expect(frames).toEqual([[60], []])
})

test('weak partials of a dominant tone are ignored but a strong octave and chord survive', () => {
  const { step, attacks } = piano()
  for (let i = 0; i < 8; i++)
    step([48], 0.99, 0.1, [
      [60, 0.86],
      [67, 0.87],
      [76, 0.85],
      [79, 0.84],
    ])
  expect(attacks).toEqual([48])
  for (let i = 0; i < 3; i++) step([48, 60, 64, 67], 0.98)
  expect(attacks).toEqual([48, 60, 64, 67])
})

test('sensitivity changes both gates and applies to the current input', () => {
  const { tracker, step, attacks } = piano()
  tracker.configure({ sensitivity: 0 })
  for (let i = 0; i < 4; i++) step([60], 0.88, 0.02)
  expect(attacks).toEqual([])
  tracker.configure({ sensitivity: 100 })
  for (let i = 0; i < 3; i++) step([60], 0.72, 0.003)
  expect(attacks).toEqual([60])
})

test('calibration resists isolated clicks and keeps the room below the piano gate', () => {
  const quiet = [...Array(56).fill(0.006), 0.9]
  const played = [...Array(25).fill(0.068), 0.7]
  const result = calibrate(quiet, played)!
  expect(result.sensitivity).toBe(defaultProfile.sensitivity)
  expect(thresholds(result).level).toBeCloseTo(0.018)
  expect(calibrate(quiet, [])).toBeUndefined()
  expect(calibrate(quiet, Array(30).fill(0.014))).toBeUndefined()
  expect(calibrate([], played)).toBeUndefined()
  expect(rms(Float32Array.of(0.25, -0.25))).toBeCloseTo(0.25)
})
