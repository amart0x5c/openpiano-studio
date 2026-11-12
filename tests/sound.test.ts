// @vitest-environment jsdom
import { expect, test, vi } from 'vitest'
import { parsePiece } from '../src/renderer/src/music/score'
import { perform } from '../src/renderer/src/music/sound'

test('changing speed preserves held notes, reschedules clicks and stretches rests without changing pitch', () => {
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
  let now = 0,
    tempo = 60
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
  const frame = vi.fn(),
    end = vi.fn()
  function advance(seconds: number) {
    now = seconds + 0.06 // The audio scheduler starts with 60 ms of lead time.
    vi.advanceTimersByTime(24)
  }
  try {
    perform(
      {
        score,
        notes: score.notes,
        tempo: () => tempo,
        start: 0,
        range: null,
        loop: false,
        click: true,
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
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})
