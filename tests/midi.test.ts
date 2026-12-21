import { expect, test, vi } from 'vitest'
import { MidiPerformance, silent, type MidiFrame } from '../src/renderer/src/music/midi'

function keyboard() {
  let state: MidiFrame = silent
  const stop = vi.fn()
  const start = vi.fn(() => stop)
  const piano = new MidiPerformance(start, (frame) => {
    state = frame
  })
  return {
    start,
    stop,
    reset: () => piano.reset(),
    send: (...bytes: number[]) => {
      piano.input(new Uint8Array(bytes))
      return state
    },
  }
}
test('MIDI accepts velocity, chords, zero-velocity releases and independent damper channels', () => {
  const { send, start, stop } = keyboard()
  send(0x90, 60, 42)
  expect(start).toHaveBeenCalledWith(60, 42)
  expect(send(0x91, 64, 105).held).toEqual(new Set([60, 64]))
  send(0xb0, 64, 64)
  expect(send(0x90, 60, 0).sustained.has(60)).toBe(true)
  expect(send(0x81, 64, 87).held.size).toBe(0)
  expect(stop).toHaveBeenCalledTimes(1)
  expect(send(0xb0, 64, 63).sustained.size).toBe(0)
  expect(stop).toHaveBeenCalledTimes(2)
})
test('retriggering one channel preserves a unison on another channel', () => {
  const { send, stop } = keyboard()
  send(0x91, 72, 100)
  send(0x90, 72, 84)
  send(0x90, 72, 96)
  expect(stop).toHaveBeenCalledTimes(1)
  expect(send(0xb0, 120, 0).held.has(72)).toBe(true)
  expect(send(0xb1, 123, 0).held.size).toBe(0)
})
test('controller reset, disconnect and malformed events never leave notes sounding', () => {
  const { send, start, stop, reset } = keyboard()
  send(0xf8)
  send(0xf0, 42, 0xf7)
  send(0x90, 65)
  send(0x91, 128, 1)
  expect(start).not.toHaveBeenCalled()
  send(0x9f, 21, 1)
  send(0xbf, 64, 127)
  send(0x8f, 21, 0)
  expect(send(0xbf, 121, 0).pedal).toBe(false)
  send(0x9f, 108, 127)
  reset()
  expect(stop).toHaveBeenCalledTimes(2)
  expect(send(0xff)).toEqual(silent)
})

test('key releases are independent of pedal sustain, audio monitoring and retriggers', () => {
  const up = vi.fn()
  const piano = new MidiPerformance(
    () => undefined,
    () => {},
    () => up,
  )
  const send = (...bytes: number[]) => piano.input(new Uint8Array(bytes))
  send(0xb0, 64, 127)
  send(0x90, 60, 100)
  send(0x90, 60, 0)
  expect(up).toHaveBeenCalledTimes(1)
  send(0xb0, 64, 0)
  expect(up).toHaveBeenCalledTimes(1)
  send(0x90, 60, 100)
  send(0x90, 60, 100)
  expect(up).toHaveBeenCalledTimes(2)
  send(0x80, 60, 0)
  expect(up).toHaveBeenCalledTimes(3)
  send(0x91, 60, 100)
  send(0xb1, 123, 0)
  piano.reset()
  expect(up).toHaveBeenCalledTimes(4)
})
