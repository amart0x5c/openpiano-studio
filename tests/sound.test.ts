// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { parsePiece } from '../src/renderer/src/music/score'

const score = parsePiece({
  title: 'Pulse',
  pages: [
    {
      xml: `<score-partwise><part><measure>
    <attributes><divisions>1</divisions></attributes>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>
    <note><rest/><duration>1</duration></note>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>
    </measure></part></score-partwise>`,
    },
  ],
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function setupAudio() {
  // The sound module keeps one AudioContext per window.
  vi.resetModules()
  const audio = await import('../src/renderer/src/music/sound')
  const gain = {
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  }
  const node = { connect: () => node, disconnect: vi.fn(), gain }
  const source = () => ({
    ...node,
    frequency: { value: 0 },
    start: vi.fn(),
    stop: vi.fn(),
    buffer: undefined,
  })
  const keys: ReturnType<typeof source>[] = []
  const ticks: ReturnType<typeof source>[] = []
  let now = 0
  class AudioClock {
    get currentTime() {
      return now
    }
    createDynamicsCompressor() {
      return node
    }
    createGain() {
      return node
    }
    createBuffer() {
      return { getChannelData: () => new Float32Array(1) }
    }
    createBufferSource() {
      const key = source()
      keys.push(key)
      return key
    }
    createOscillator() {
      const tick = source()
      ticks.push(tick)
      return tick
    }
  }
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', AudioClock)
  function advance(seconds: number) {
    now = seconds
    vi.advanceTimersByTime(24)
  }
  return { audio, advance, gain, keys, ticks }
}

test('changing speed preserves held notes, reschedules clicks and stretches rests without changing pitch', async () => {
  const {
    audio: { perform },
    advance: moveClock,
    keys,
    ticks,
  } = await setupAudio()
  const advance = (s: number) => moveClock(s + 0.06) // 60 ms playback lead time
  let tempo = 60
  const frame = vi.fn(),
    end = vi.fn()
  perform(
    {
      score,
      notes: score.notes,
      tempo: () => tempo,
      start: 0,
      range: null,
      loop: false,
      click: () => true,
    },
    frame,
    end,
  )
  advance(0.9)
  expect(ticks).toHaveLength(2)
  tempo = 30
  advance(0.9)
  expect(keys).toHaveLength(1)
  expect(ticks[1].stop).toHaveBeenLastCalledWith()
  advance(1.05)
  expect(ticks[2].start.mock.calls[0][0]).toBeCloseTo(1.16)
  advance(2.1)
  expect(frame.mock.calls.at(-1)![0]).toBeCloseTo(1.5)
  expect(keys).toHaveLength(1)
  advance(3)
  expect(keys[1].start.mock.calls[0][0]).toBeCloseTo(3.16)
  expect(keys[1].buffer).toBe(keys[0].buffer)
  advance(5.11)
  expect(end).toHaveBeenCalledOnce()
})

test('the free pulse preserves the beat phase on pause and respects live volume changes', async () => {
  const {
    audio: { startPulse, setClickVolume },
    advance,
    ticks,
    gain,
  } = await setupAudio()
  const stop = startPulse(() => 60, 4, 0.75)
  expect(ticks).toHaveLength(0)
  advance(0.24)
  expect(ticks[0].start).toHaveBeenCalledWith(expect.closeTo(0.25))
  expect(gain.setValueAtTime).toHaveBeenLastCalledWith(
    expect.closeTo(0.352, 6),
    expect.closeTo(0.25),
  )
  setClickVolume(0)
  advance(1.24)
  expect(gain.setValueAtTime).toHaveBeenLastCalledWith(0, expect.closeTo(1.25))
  stop()
  advance(2.24)
  expect(ticks).toHaveLength(2)
})

test('the full metronome slider is linear for normal and accented clicks', async () => {
  const {
    audio: { setClickVolume, tickSound },
    gain,
  } = await setupAudio()
  for (const [volume, peak] of [
    [0, 0],
    [0.25, 0.22],
    [0.4, 0.352],
    [0.5, 0.44],
    [0.75, 0.66],
    [0.8, 0.704],
    [0.9, 0.792],
    [1, 0.88],
  ]) {
    setClickVolume(volume)
    for (const accent of [false, true]) {
      tickSound(accent)
      expect(gain.setValueAtTime).toHaveBeenLastCalledWith(expect.closeTo(peak, 6), 0)
    }
  }
})

test('switching clicks cancels queued pulses without repeating a six-note chord', async () => {
  const {
    audio: { perform },
    advance,
    ticks,
    keys,
  } = await setupAudio()
  const chord = [48, 55, 60, 64, 67, 72].map((midi, i) => ({
    ...score.notes[0],
    midi,
    id: String(i),
    length: 3,
  }))
  let enabled = true
  const cancel = perform(
    {
      score,
      notes: chord,
      start: 0,
      range: null,
      loop: false,
      tempo: () => 60,
      click: () => enabled,
    },
    vi.fn(),
    vi.fn(),
  )
  expect(keys).toHaveLength(6)
  expect(ticks).toHaveLength(1)
  expect(ticks[0].start.mock.calls[0]).toEqual(keys[0].start.mock.calls[0])
  advance(0.94)
  expect(ticks).toHaveLength(2)
  enabled = false
  advance(0.98)
  expect(ticks[1].stop).toHaveBeenLastCalledWith()
  enabled = true
  advance(1.94)
  expect(ticks).toHaveLength(3)
  expect(keys).toHaveLength(6)
  cancel()
})
