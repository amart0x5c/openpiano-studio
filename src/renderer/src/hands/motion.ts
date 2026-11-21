import { attacks, type Note } from '../music/score'
import type { Fingering } from '../music/fingering'

// Horizontal and depth coordinates are in white-key widths, time in quarter notes.
type Key = { p: number; t: number; d: number; f: number }
type Frame = {
  t: number
  cx: number
  back: number
  positions: { x: number; z: number; top: number; n: Key | null }[]
}
export const black = (p: number) => [1, 3, 6, 8, 10].includes(p % 12)
export const x = (p: number) =>
  Math.floor(p / 12) * 7 - 35 + [0, 0.5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6][p % 12]
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const ease = (t: number) => t * t * (3 - 2 * t)
const blend = (a: number, b: number, t: number) => a + (b - a) * t
const mean = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length
const reach = [-2.03, -0.86, 0, 0.83, 1.62]
const depth = [2.09, 1.01, 0.78, 1.03, 1.55]
export function floorIndex(events: Frame[], t: number) {
  let l = 0,
    r = events.length
  while (l < r) {
    const i = (l + r) >> 1
    if (events[i].t <= t + 1e-6) l = i + 1
    else r = i
  }
  return l - 1
}

export function prepare(notes: Note[], fingers: Fingering) {
  const events = attacks(notes, { start: 0, end: Infinity })
  return [1, 2].map((staff) => {
    const sign = staff === 1 ? 1 : -1
    const poses: Frame[] = []
    const groups = new Map<number, Key[]>()
    for (const { note, at, length } of events) {
      const f = fingers.get(note)
      if (note.staff !== staff || !f) continue
      const time = Math.round(at * 1e6) / 1e6
      if (!groups.has(time)) groups.set(time, [])
      groups.get(time)!.push({ p: note.midi, t: time, d: length, f })
    }
    let held: Key[] = []
    for (const [t, group] of groups) {
      held = held.filter(
        (n) => n.t + n.d > t + 1e-6 && !group.some((k) => n.f === k.f || n.p === k.p),
      )
      for (const k of group) {
        const same = held.find((n) => n.p === k.p)
        if (same) same.d = Math.max(same.d, k.d)
        else held.push(k)
      }
      const ns = held
      const assigned: (Key | null)[] = Array(5).fill(null)
      for (const n of ns) assigned[n.f - 1] = n
      // Shift the hand as a unit first. Interpolate the free fingertips between
      // their occupied neighbours so the unused fingers do not cross a held key.
      const cx = mean(ns.map((n) => x(n.p) - sign * reach[n.f - 1]))
      const back = Math.min(
        1.47,
        Math.max(0, ...ns.filter((n) => black(n.p)).map((n) => depth[n.f - 1] + 0.09)),
      )
      const positions = assigned.map((n, i) => {
        const local = (j: number) => (x(assigned[j]!.p) - cx) * sign
        let lo = i,
          hi = i
        while (lo >= 0 && !assigned[lo]) lo--
        while (hi < 5 && !assigned[hi]) hi++
        let px = reach[i]
        if (n) px = local(i)
        else if (lo >= 0 && hi < 5)
          px = blend(local(lo), local(hi), (reach[i] - reach[lo]) / (reach[hi] - reach[lo]))
        else if (lo >= 0) px = Math.max(px, local(lo) + 0.69 * (i - lo))
        else if (hi < 5) px = Math.min(px, local(hi) - 0.69 * (hi - i))
        const z = n
          ? black(n.p)
            ? -0.36
            : Math.max(0.68, depth[i] - 0.35 * back)
          : depth[i] - back * 0.73
        return { x: cx + px * sign, z, top: n && black(n.p) ? 0.46 : 0, n }
      })

      poses.push({ t, cx, back, positions })
    }
    return poses
  })
}
export function poseAt(poses: Frame[], t: number) {
  if (!poses.length) return null
  const i = Math.max(0, floorIndex(poses, t))
  const a = poses[i],
    next = poses[i + 1]
  const b = next ?? a
  const travel = Math.abs(a.cx - b.cx)
  const duration = Math.max(0.001, Math.min(0.36 + travel * 0.04, (b.t - a.t) * 0.79))
  const u = a === b ? 0 : clamp(1 - (b.t - t) / duration, 0, 1)
  const w = ease(u)
  const swing = Math.sin(Math.PI * u)
  const lift = 0.14 * swing + clamp(travel / 8, 0, 0.45) * swing
  const back = blend(a.back, b.back, w)
  const cx = blend(a.cx, b.cx, w)
  const points = a.positions.map((p, j) => {
    const q = b.positions[j]
    const same = p.n && p.n === q.n
    const moveStart = p.n
      ? Math.max(
          b.t - duration,
          Math.min(p.n.t + p.n.d - 0.08, b.t - Math.min(duration, 0.16 + travel * 0.017)),
        )
      : b.t - duration
    const step =
      same || a === b ? 0 : ease(clamp((t - moveStart) / Math.max(0.001, b.t - moveStart), 0, 1))
    const end = p.n ? p.n.t + p.n.d : -Infinity
    const active = p.n && t >= p.n.t - 1e-6 && t < end - 1e-6
    const released = p.n && t >= end - 1e-6
    const attack = active && p.n ? clamp((t - p.n.t) * 18, 0, 1) : 1
    const idle = p.z < 0.6 ? 0.94 : 0.65
    const startY =
      p.n && p.n.t > t + 1e-6
        ? idle
        : p.n
          ? 0.17 + p.top - 0.045 * attack + (released ? 0.55 * ease(clamp((t - end) * 9, 0, 1)) : 0)
          : idle
    const endY = q.n ? 0.17 + q.top : q.z < 0.6 ? 0.94 : 0.65
    const rise = same ? 0 : Math.sin(Math.PI * step) * (p.n || q.n ? 0.47 : 0.12)
    const engaged = p.n && p.n.t <= t + 1e-6 ? 1 - ease(clamp((t - end) * 8, 0, 1)) : 0
    const contact = same
      ? engaged
      : blend(engaged, q.n ? 1 : 0, step) * (1 - 0.78 * Math.sin(Math.PI * step) ** 2)
    return {
      active: !!active,
      x: blend(p.x, q.x, step),
      y: blend(startY, endY, step) + rise,
      z: blend(p.z, q.z, step),
      contact,
      press: blend(0.07 + 0.055 * attack, 0.07, step),
    }
  })
  return { cx, back, lift, points }
}

export type Pose = ReturnType<typeof poseAt>
