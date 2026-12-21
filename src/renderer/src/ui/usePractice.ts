import type { Attack } from './Microphone'
import { useEffect, useMemo, useRef, useState } from 'react'
import { attacks, type Score, type Note, type Span } from '../music/score'
import { expression } from '../music/expression'
import { Attempt, targets, emptyResult, type Target, type Result } from '../music/practice'
import { assess, onTimeMs, type Played, type Report } from '../music/performance'
import { liveNote, tickSound } from '../music/sound'

type Options = {
  score: Score
  notes: Note[]
  range: Span | null
  backing: Note[]
  performing: boolean
  listening: boolean
  running: boolean
  timed: boolean
  click: boolean
  loop: boolean
  accelerate: boolean
  bpm: number
  beat: number
  countIn: boolean
  seek: (beat: number) => void
  end: () => void
  faster: () => void
}

type Feedback = {
  report?: Report
  result: Result
  round: number
  countdown: number
  done: boolean
  matched: number[]
  target?: Target
  wrong?: number
  missed: boolean
}
const initial: Feedback = {
  result: emptyResult,
  round: 1,
  countdown: 0,
  done: false,
  matched: [],
  missed: false,
}

function buildRun(opts: Options, range: Span, start: number, round: number, streak: number) {
  const part = { start, end: range.end }
  const style = expression(opts.score)
  const clock = style.clock(part)
  const groups = targets(opts.notes, part, opts.performing ? clock.elapsed : undefined).map(
    (g) => ({
      ...g,
      at: clock.elapsed(g.at),
    }),
  )
  const backing = attacks(opts.backing, part).map((a) => ({
    pitch: a.note.midi,
    at: clock.elapsed(a.at),
    until: clock.elapsed(style.sound(a, part).until),
  }))
  const beats = opts.timed && opts.countIn && round === 1 ? 4 : 0
  return {
    played: [] as Played[],
    attempt: new Attempt(groups, opts.timed),
    clock,
    backing,
    first: start,
    elapsed: -beats,
    end: clock.elapsed(part.end),
    round,
    streak,
    pulse: Math.ceil(start),
    next: 0,
    countdown: beats ? beats + 1 : 0,
    wrongUntil: 0,
    missUntil: 0,
    wrong: undefined as number | undefined,
  }
}

// Only physical/user attacks reach the evaluator. Backing and clicks follow the
// same clock and pause at the next unanswered group in wait mode.
export function usePractice(opts: Options) {
  const latest = useRef(opts)
  latest.current = opts
  const run = useRef<ReturnType<typeof buildRun> | null>(null)
  const input = useRef<Attack | null>(null)
  const lastTick = useRef<number | undefined>(undefined)
  const [feedback, setFeedback] = useState(initial)
  const { score, notes, range, backing, running, timed, performing } = opts
  const plan = useMemo(() => (range ? targets(notes, range) : []), [notes, range])
  function reset() {
    run.current = null
    input.current = null
    setFeedback(initial)
  }
  useEffect(reset, [score, notes, range, timed, backing])
  useEffect(() => {
    if (!running || !range || !plan.length) return
    const passage = range
    const start = Math.max(range.start, latest.current.beat)
    let current = run.current ?? buildRun(latest.current, range, start, 1, 0)
    run.current = current
    const voices = new Set<{ until: number; stop: () => void }>()
    function silence() {
      for (const v of voices) v.stop()
      voices.clear()
    }
    let frame = 0,
      finished = false
    lastTick.current = performance.now()
    function publish(done = false) {
      const { attempt, countdown, round, wrong, missUntil } = current
      setFeedback({
        done,
        report:
          done && performing
            ? assess(attempt.groups, current.played, latest.current.bpm)
            : undefined,
        round,
        countdown,
        result: { ...attempt.result },
        matched: attempt.matched,
        target: attempt.next,
        wrong,
        missed: missUntil > 0,
      })
    }
    function update(now: number, pitch?: number, micDelayMs?: number) {
      if (finished || run.current !== current) return
      const config = latest.current
      const rate = config.bpm / 60000
      const delta = (now - (lastTick.current ?? now)) * rate
      lastTick.current = now
      const tolerance = onTimeMs * rate
      const attempt = current.attempt
      const before = attempt.result.missed
      // Keep the visual clock live. Allow frames in flight to arrive before
      // marking a miss, then judge the detected onset with normal tolerance.
      const grace = config.listening && timed ? 120 : 0
      current.elapsed = performing
        ? current.elapsed + delta
        : attempt.move(current.elapsed + delta, tolerance + grace * rate)
      const onset = current.elapsed - Math.min(micDelayMs ?? 0, grace) * rate
      const count = Math.max(0, Math.ceil(-current.elapsed))
      if (count !== current.countdown) {
        current.countdown = count
        if (count) tickSound(count === 4)
        publish()
      }
      if (performing && pitch !== undefined && onset >= -tolerance && onset <= current.end) {
        const written = current.clock.written(onset)
        const bar =
          score.bars.find((b) => b.start + b.length > written)?.number ?? score.bars.length
        const strike: Played = { pitch, at: onset, bar }
        current.played.push(strike)
        if (micDelayMs !== undefined) return
        // Clip held notes at the end. An interrupted clock contributes no pause time.
        const take = current
        strike.held = take.end - onset
        return () => {
          if (run.current !== take) return
          const partial =
            lastTick.current === undefined ? 0 : (performance.now() - lastTick.current) * rate
          strike.held = Math.max(0, Math.min(take.end, take.elapsed + partial) - onset)
        }
      }
      if (count) {
        // A slightly early first key is valid even in the final count-in click.
        if (!performing && pitch !== undefined && onset >= -tolerance && attempt.next?.at === 0) {
          attempt.press(pitch, onset, tolerance)
          publish()
        }
        return
      }
      if (!performing && pitch !== undefined) {
        const at = attempt.next?.at
        if (attempt.press(pitch, onset, tolerance)) {
          // A learner can move faster than the guide in wait mode.
          if (!timed && at !== undefined) current.elapsed = Math.max(current.elapsed, at)
          current.wrong = undefined
        } else {
          current.wrong = pitch
          current.wrongUntil = now + 460
        }
        publish()
      }
      if (attempt.result.missed !== before) {
        current.missUntil = now + 400
        publish()
      }
      if (current.missUntil && now >= current.missUntil) {
        current.missUntil = 0
        publish()
      }
      if (current.wrong !== undefined && now >= current.wrongUntil) {
        current.wrong = undefined
        publish()
      }

      const { elapsed, clock } = current
      const position = Math.min(passage.end, clock.written(elapsed))
      for (const voice of voices)
        if (voice.until <= elapsed) {
          voice.stop()
          voices.delete(voice)
        }
      while (current.next < current.backing.length && current.backing[current.next].at <= elapsed) {
        const a = current.backing[current.next++]
        if (a.until > elapsed) voices.add({ until: a.until, stop: liveNote(a.pitch, 76) })
      }
      if (current.pulse <= position + 1e-7 && current.pulse < passage.end) {
        if (config.click)
          tickSound(score.bars.some((b) => Math.abs(b.start - current.pulse) < 1e-6))
        current.pulse = Math.floor(position + 1e-7) + 1
      }
      if (
        performing
          ? elapsed < current.end + grace * rate
          : elapsed < current.end || (attempt.next && timed)
      ) {
        config.seek(position)
        return
      }
      silence()
      if (!config.loop) {
        finished = true
        publish(true)
        run.current = null
        config.end()
        return
      }
      let streak = attempt.perfect && current.first === passage.start ? current.streak + 1 : 0
      if (streak >= 3 && timed && config.accelerate) {
        config.faster()
        streak = 0
      }
      current = buildRun(config, passage, passage.start, current.round + 1, streak)
      run.current = current
      config.seek(passage.start)
      publish()
    }
    function tick() {
      update(performance.now())
      if (!finished && run.current === current) frame = requestAnimationFrame(tick)
    }
    input.current = (pitch, delay) => update(performance.now(), pitch, delay)
    publish()
    tick()
    return () => {
      input.current = null
      lastTick.current = undefined
      cancelAnimationFrame(frame)
      silence()
    }
  }, [running, plan, score, range, timed, backing, performing])
  const upcoming =
    feedback.target ??
    (feedback === initial && !running && plan.length
      ? (plan.find((g) => g.at >= opts.beat - 1e-6) ?? plan[0])
      : undefined)
  return {
    feedback,
    upcoming,
    inProgress: !!run.current,
    reset,
    press: (pitch: number, delay?: number) => input.current?.(pitch, delay),
  }
}
