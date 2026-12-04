import { expression } from './expression'
import { attacks, passages, type Note, type Score, type Span } from './score'

let audio: AudioContext
let master: GainNode
const samples = new Map<number, AudioBuffer>()
let volume = 0.7
export const defaultClickVolume = 0.4
let clickVolume = defaultClickVolume

export function setClickVolume(value: number) {
  clickVolume = value
}

function context() {
  if (!audio) {
    audio = new AudioContext()
    master = audio.createGain()
    master.gain.value = volume
    const limiter = audio.createDynamicsCompressor()
    master.connect(limiter).connect(audio.destination)
  }
  if (audio.state === 'suspended') void audio.resume()
  return audio
}
export function setVolume(value: number) {
  volume = value
  if (master) master.gain.setTargetAtTime(value, audio.currentTime, 0.02)
}

// Synthesize one reusable piano-like sample per key. Higher partials decay
// faster than the fundamental and drift slightly sharp with string stiffness.
function sample(midi: number) {
  const cached = samples.get(midi)
  if (cached) return cached
  const hz = 440 * 2 ** ((midi - 69) / 12)
  const rate = 24000,
    seconds = 5
  const buf = audio.createBuffer(1, rate * seconds, rate)
  const data = buf.getChannelData(0)
  const levels = [0.54, 0.31, 0.19, 0.076, 0.047, 0.025, 0.012]
  for (let p = 1; p <= levels.length; p++) {
    const freq = hz * p * Math.sqrt(1 + 0.00016 * p * p)
    if (freq > rate * 0.48) break
    const omega = (2 * Math.PI * freq) / rate
    const fall = Math.exp(-(0.67 + 0.35 * p + hz / 1450) / rate)
    let amp = levels[p - 1]
    for (let i = 0; i < data.length; i++) {
      data[i] += amp * (Math.sin(omega * i) + 0.43 * Math.sin(omega * 1.0016 * i))
      amp *= fall
    }
  }
  for (let i = 0; i < data.length; i++) data[i] *= Math.min(1, i / 75)
  samples.set(midi, buf)
  return buf
}
function play(midi: number, at: number, length: number, gain: number, destination: AudioNode) {
  const src = audio.createBufferSource(),
    env = audio.createGain()
  src.buffer = sample(midi)
  env.gain.setValueAtTime(gain, at)
  function release(end: number) {
    env.gain.cancelScheduledValues(at + 0.001)
    env.gain.setTargetAtTime(0, Math.max(at + 0.06, end - 0.04), 0.055)
    src.stop(end + 0.32)
  }
  src.connect(env).connect(destination)
  src.start(at)
  release(at + length)
  return { src, release }
}
export function liveNote(midi: number, velocity: number) {
  const ctx = context()
  sample(midi)
  const voice = play(midi, ctx.currentTime, 5, 0.42 * (velocity / 127) ** 1.35, master)
  return () => voice.release(ctx.currentTime + 0.04)
}
export function preview(midis: number[]) {
  const now = context().currentTime
  for (const m of midis) play(m, now, 0.65, 0.32, master)
}

export function previewNotes(
  score: Score,
  notes: Note[],
  bpm: number,
  highlight?: (notes: Note[]) => void,
) {
  const ctx = context()
  const style = expression(score)
  const held = new Set(notes)
  // Prepare uncached samples before starting the chord on one audio clock.
  for (const note of notes) sample(note.midi)
  const now = ctx.currentTime
  const sources = notes.map((note) => {
    const span = { start: note.start, end: score.duration }
    const { gain, until } = style.sound({ note, at: note.start, length: note.length }, span)
    const { src: source } = play(
      note.midi,
      now,
      Math.min(3, (style.clock(span).elapsed(until) * 60) / bpm),
      gain,
      master,
    )
    source.onended = () => {
      held.delete(note)
      highlight?.([...held])
    }
    return source
  })
  highlight?.(notes)
  return () => {
    for (const source of sources) {
      source.onended = null
      source.stop()
    }
  }
}

export function tickSound(
  accent: boolean,
  at = context().currentTime,
  destination: AudioNode = master,
) {
  const osc = audio.createOscillator(),
    g = audio.createGain()
  osc.frequency.value = accent ? 1400 : 980
  g.gain.setValueAtTime(0.88 * clickVolume, at)
  g.gain.setTargetAtTime(0, at + 0.003, 0.008)
  osc.connect(g).connect(destination)
  osc.start(at)
  osc.stop(at + 0.05)
  return osc
}

// When the score clock is stopped, keep time on the audio clock instead.
// A short look-ahead keeps the pulse even when the score is being redrawn.
export function startPulse(tempo: () => number, beats: number, phase?: number) {
  const ctx = context()
  let interval = 60 / tempo()
  let beat = phase === undefined ? 0 : Math.floor(phase) + 1
  let next = ctx.currentTime + (beat - (phase ?? 0)) * interval
  let pending: OscillatorNode | undefined
  function schedule() {
    const now = ctx.currentTime
    const seconds = 60 / tempo()
    if (seconds !== interval) {
      next = now + (next - now) * (seconds / interval)
      interval = seconds
    }
    // Skip missed beats after a stall instead of playing a burst of clicks.
    if (next < now - 0.04) {
      const missed = Math.ceil((now - 0.04 - next) / interval)
      next += interval * missed
      beat += missed
    }
    if (next < now + 0.06) {
      pending = tickSound(beat++ % beats === 0, next)
      next += interval
    }
  }
  schedule()
  const timer = window.setInterval(schedule, 20)
  return () => {
    window.clearInterval(timer)
    pending?.stop()
  }
}

type Options = {
  score: Score
  notes: Note[]
  tempo: () => number
  start: number
  range: Span | null
  loop: boolean
  click: () => boolean
}
export function perform(options: Options, frame: (beat: number) => void, end: () => void) {
  const ctx = context()
  const bus = ctx.createGain()
  bus.connect(master)
  const { score, tempo, notes, range, loop, click } = options
  let ticking = click()
  let sec = 60 / tempo()
  // Keep track only of sounding notes and the short look-ahead queue.
  const scheduled = new Map<
    AudioScheduledSourceNode,
    { at: number; until?: number; release?: (end: number) => void }
  >()
  const full = range || { start: 0, end: score.duration }
  let path = passages(score, options.start, range)
  let index = 0,
    origin = ctx.currentTime + 0.06
  const style = expression(score)
  let clock = style.clock(path[0])
  let events = attacks(notes, path[0]),
    next = 0,
    beat = Math.ceil(path[0].start)
  let timer: number
  function stop() {
    window.clearInterval(timer)
    bus.gain.setTargetAtTime(0, ctx.currentTime, 0.008)
    setTimeout(() => bus.disconnect(), 100)
  }
  function retime(now: number, seconds: number) {
    // Keep the current repeat pass and elapsed fraction of any fermata.
    const elapsed = (now - origin) / sec
    origin = now - elapsed * seconds
    sec = seconds
    for (const [node, event] of scheduled) {
      if (event.at > now) {
        node.stop()
        scheduled.delete(node)
      } else if (event.until !== undefined && event.until > elapsed) {
        event.release?.(origin + event.until * sec)
      }
    }
    // Requeue only attacks that haven't sounded yet, without striking held notes again.
    while (next > 0 && clock.elapsed(events[next - 1].at) > elapsed) next--
    while (beat > Math.ceil(path[index].start) && clock.elapsed(beat - 1) > elapsed) beat--
  }
  function tick() {
    let part = path[index]
    const now = ctx.currentTime
    const seconds = 60 / tempo()
    if (seconds !== sec) retime(now, seconds)
    if (now >= origin + clock.elapsed(part.end) * sec) {
      origin += clock.elapsed(part.end) * sec
      index++
      if (index === path.length) {
        if (!loop) {
          stop()
          end()
          return
        }
        path = passages(score, full.start, range)
        index = 0
      }
      scheduled.clear()
      part = path[index]
      clock = style.clock(part)
      events = attacks(notes, part)
      next = 0
      beat = Math.ceil(part.start)
    }
    const position = clock.written((now - origin) / sec)
    const horizon = position + 0.16 / sec
    while (next < events.length && events[next].at < horizon) {
      const e = events[next++]
      const { until, gain } = style.sound(e, part)
      const at = origin + clock.elapsed(e.at) * sec
      const { src, release } = play(
        e.note.midi,
        at,
        (clock.elapsed(until) - clock.elapsed(e.at)) * sec,
        gain,
        bus,
      )
      scheduled.set(src, { at, until: clock.elapsed(until), release })
      src.onended = () => {
        scheduled.delete(src)
      }
    }
    if (ticking !== click()) {
      ticking = click()
      // Cancel queued clicks without restarting notes already in progress.
      if (!ticking) {
        for (const [node, event] of scheduled) {
          if (event.until === undefined && event.at > now) {
            node.stop()
            scheduled.delete(node)
          }
        }
      }
      beat = Math.ceil(Math.max(part.start, position))
    }
    while (ticking && beat < horizon && beat < part.end) {
      const at = origin + clock.elapsed(beat) * sec
      const osc = tickSound(
        score.bars.some((b) => Math.abs(b.start - beat) < 0.001),
        at,
        bus,
      )
      scheduled.set(osc, { at })
      osc.onended = () => {
        scheduled.delete(osc)
      }
      beat++
    }
    frame(Math.max(position, part.start))
  }
  timer = window.setInterval(tick, 24)
  tick()
  return stop
}
