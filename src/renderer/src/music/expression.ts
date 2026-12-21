import type { Attack, Score, Span } from './score'

const levels: Record<string, number> = {
  pppp: 0.22,
  ppp: 0.32,
  pp: 0.44,
  p: 0.6,
  mp: 0.77,
  mf: 1,
  f: 1.22,
  ff: 1.45,
  fff: 1.62,
  ffff: 1.8,
}

// The finger lifts before any additional sound sustained by the pedal.
export function keyEnd(e: Attack) {
  const marks = e.note.marks ?? []
  const ratio = e.note.tieStart
    ? 1
    : marks.includes('staccatissimo')
      ? 0.24
      : marks.includes('staccato')
        ? 0.46
        : 1
  return e.at + e.length * ratio
}

// A piano score usually shares dynamics and the sustain pedal across both staves.
// A fermata delays the following beat once, even if printed on both staves.
export function expression(score: Score) {
  const dynamics = score.directions.filter(
    (d) => d.kind === 'dynamic' && Object.hasOwn(levels, d.value),
  )
  const wedges = score.directions.filter((d) => d.kind === 'wedge')
  const pedal = score.directions.filter(
    (d) =>
      d.kind === 'pedal' && ['start', 'stop', 'change', 'resume', 'discontinue'].includes(d.value),
  )
  const holds = new Map<number, number>()
  for (const d of score.directions)
    if (d.kind === 'hold') {
      holds.set(d.at, Math.max(holds.get(d.at) ?? 0, Math.min(2, Number(d.value) * 0.5)))
    }
  const levelAt = (at: number) => levels[dynamics.findLast((d) => d.at <= at)?.value ?? 'mf']
  const ramps = wedges.flatMap((d, i) => {
    if (!['crescendo', 'diminuendo'].includes(d.value)) return []
    const to = wedges.slice(i + 1).find((e) => e.number === d.number && e.value === 'stop')?.at
    if (to === undefined || to <= d.at) return []
    const from = levelAt(d.at)
    const next = dynamics.find((e) => Math.abs(e.at - to) < 0.01)
    return [
      {
        at: d.at,
        to,
        from,
        end: next ? levels[next.value] : from * (d.value === 'crescendo' ? 1.4 : 0.65),
      },
    ]
  })
  function intensity(at: number) {
    const ramp = ramps.findLast((r) => r.at <= at)
    if (!ramp || dynamics.some((d) => d.at > ramp.at && d.at <= at)) return levelAt(at)
    return ramp.from + (ramp.end - ramp.from) * Math.min(1, (at - ramp.at) / (ramp.to - ramp.at))
  }
  function sound(e: Attack, span: Span) {
    const marks = e.note.marks ?? []
    const strength = marks.includes('strong-accent') ? 1.55 : marks.includes('accent') ? 1.33 : 1
    let until = keyEnd(e)
    const down = pedal.findLast((d) => d.at <= until)
    if (down && !['stop', 'discontinue'].includes(down.value)) {
      const up = pedal.find(
        (d) => d.at > until && ['stop', 'change', 'discontinue'].includes(d.value),
      )
      until = up?.at ?? span.end
    }
    return {
      until: Math.min(until, span.end),
      gain: intensity(e.at) * strength * (e.note.staff === 1 ? 0.3 : 0.24),
    }
  }
  function clock(span: Span) {
    const pauses = Array.from(holds).filter(([at]) => at > span.start && at <= span.end)
    function elapsed(beat: number) {
      let t = beat - span.start
      for (const [at, extra] of pauses) if (at <= beat) t += extra
      return t
    }
    function written(elapsed: number) {
      let t = elapsed + span.start
      for (const [at, extra] of pauses) {
        if (t < at) break
        if (t < at + extra) return at - 1e-5
        t -= extra
      }
      return t
    }
    return { elapsed, written }
  }
  return { sound, clock }
}
