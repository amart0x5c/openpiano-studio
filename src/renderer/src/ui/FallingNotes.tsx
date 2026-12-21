import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
} from 'react'
import type { Layout } from '../music/keyboard'
import { label, type Lang, type Strings } from '../i18n'
import type { Score, Note, Span } from '../music/score'

type Props = {
  score: Score
  beat: number
  layout: Layout
  zoom: number
  fingers?: ReadonlyMap<Note, number>
  names: Lang | null
  t: Strings
  keys: ReactNode
  selected: Note[]
  active: Note[]
  range: Span | null
  staff: number
  pick: (notes: Note[], extend: boolean) => void
  move?: (beat: number) => void
  setZoom: (value: number) => void
}

type Rect = { x: number; y: number; w: number; h: number }
type Block = Rect & { note: Note }
const colors = ['#886ffc', '#18b39f']
const dark = ['#5741d1', '#077f80']
const light = ['#c1baff', '#8bf3de']

// Start at the first item whose end could be visible. The prefix maximum
// keeps long bass notes in view without scanning earlier pages every frame.
function firstVisible(ends: number[], beat: number) {
  let lo = 0,
    hi = ends.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (ends[mid] <= beat) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function FallingNotes({
  score,
  layout,
  keys,
  beat,
  zoom,
  names,
  fingers,
  t,
  selected,
  active,
  range,
  staff,
  pick,
  move,
  setZoom,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [box, setBox] = useState<Rect>()
  const drag = useRef<{ x: number; y: number; blocks: Block[] }>(undefined)
  const blocks = useRef<Block[]>([])
  const index = useMemo(() => {
    let end = 0
    return {
      notes: score.notes.map((n) => (end = Math.max(end, n.start + n.length))),
      bars: score.bars.map((b) => b.start + b.length),
    }
  }, [score])
  const chosen = useMemo(() => new Set(selected), [selected])
  const unit = (Math.max(28, Math.min(78, size.height / 6)) * zoom) / 100
  useLayoutEffect(() => {
    const el = canvas.current!
    const resize = new ResizeObserver(() => {
      const width = el.clientWidth,
        height = el.clientHeight
      const ratio = Math.min(2, window.devicePixelRatio)
      el.width = Math.round(width * ratio)
      el.height = Math.round(height * ratio)
      setSize({ width, height })
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = canvas.current!
    function wheel(e: WheelEvent) {
      if (!e.deltaY) return
      e.preventDefault()
      if (e.ctrlKey) setZoom(Math.min(220, Math.max(60, zoom - 10 * Math.sign(e.deltaY))))
      else move?.(Math.max(0, Math.min(score.duration - 0.0001, beat + e.deltaY / unit)))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [beat, unit, zoom, score.duration, move, setZoom])
  useLayoutEffect(() => {
    const el = canvas.current!
    const g = el.getContext('2d')!
    const { width: w, height: h } = size
    if (!w || !h) return
    const horizon = beat + h / unit
    const y = (at: number) => h - (at - beat) * unit
    const bg = g.createLinearGradient(0, 0, 0, h)
    bg.addColorStop(0, '#191b35')
    bg.addColorStop(1, '#2c3053')
    g.setTransform(el.width / w, 0, 0, el.height / h, 0, 0)
    g.fillStyle = bg
    g.fillRect(0, 0, w, h)
    for (const k of layout) {
      g.fillStyle = k.black ? '#0e122839' : k.pitch % 12 === 0 ? '#a7b7ff39' : '#a7b7ff13'
      g.fillRect(Math.round(k.x * w), 0, k.black ? k.w * w : 1, h)
    }
    const bars = score.bars
    for (let i = firstVisible(index.bars, beat); i < bars.length && bars[i].start <= horizon; i++) {
      const bar = bars[i]
      const top = y(bar.start)
      const denominator = Number(bar.meter?.split('/')[1]) || 4
      const step = 4 / denominator
      g.fillStyle = '#a5afd927'
      for (let a = bar.start + step; a < bar.start + bar.length - 1e-5 && a <= horizon; a += step)
        if (a >= beat) g.fillRect(0, Math.round(y(a)), w, 1)
      g.fillStyle = '#b5bff765'
      g.fillRect(0, Math.round(top) - 1, w, 1)
      g.font = '600 12px system-ui'
      g.fillStyle = '#d0d5ee'
      g.textAlign = 'left'
      g.fillText(String(bar.number), 8, top - 7)
    }
    const sounding = new Set(active)
    const visible: Block[] = []
    for (let i = firstVisible(index.notes, beat); i < score.notes.length; i++) {
      const n = score.notes[i]
      if (n.start > horizon) break
      if (n.start + n.length <= beat) continue
      const key = layout[n.midi - layout[0].pitch]
      if (!key) continue
      const top = y(n.start + n.length)
      const height = Math.max(4, n.length * unit - 2)
      visible.push({
        note: n,
        x: key.x * w + 1,
        y: top + 1,
        w: Math.max(4, key.w * w - 2),
        h: height,
      })
    }
    // Paint the narrower accidentals last, as on the physical keyboard.
    visible.sort((a, b) => b.w - a.w)
    for (const b of visible) {
      const n = b.note
      const hand = n.staff === 1 ? 0 : 1
      const playing = sounding.has(n)
      const picked = chosen.has(n)
      const outside = range && (n.start >= range.end || n.start + n.length <= range.start)
      g.globalAlpha = outside || (staff && staff !== n.staff) ? 0.32 : 1
      const fill = g.createLinearGradient(b.x, 0, b.x + b.w, 0)
      fill.addColorStop(0, playing ? light[hand] : colors[hand])
      fill.addColorStop(1, playing ? colors[hand] : dark[hand])
      g.fillStyle = fill
      g.beginPath()
      g.roundRect(b.x, b.y, b.w, b.h, Math.min(5, b.h / 3, b.w / 3))
      g.fill()
      g.strokeStyle = picked ? '#ffde84' : playing ? '#fff' : '#ffffff60'
      g.lineWidth = picked ? 2.5 : 1
      g.stroke()
      const bottom = Math.min(h, b.y + b.h)
      const finger = fingers?.get(n)
      const available = bottom - Math.max(0, b.y)
      if ((names || finger) && available > 12 && b.w > 8) {
        g.fillStyle = '#fff'
        g.textAlign = 'center'
        g.font = 'bold 11px system-ui'
        if (finger) g.fillText(String(finger), b.x + b.w / 2, bottom - 4, b.w - 2)
        if (names && (!finger || available > 25))
          g.fillText(label(n, names), b.x + b.w / 2, bottom - (finger ? 17 : 4), b.w - 2)
      }
    }
    g.globalAlpha = 1
    blocks.current = visible
    g.fillStyle = '#cfcbff'
    g.fillRect(0, h - 2, w, 2)
    for (const n of active) {
      const k = layout[n.midi - layout[0].pitch]
      if (!k) continue
      g.fillStyle = light[n.staff === 1 ? 0 : 1]
      g.fillRect(k.x * w, h - 4, k.w * w, 4)
    }
  }, [size, beat, zoom, names, fingers, layout, score, index, chosen, active, range, staff, unit])
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const { left, top } = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - left, y: e.clientY - top }
  }
  function rect(e: PointerEvent<HTMLCanvasElement>) {
    const a = drag.current!,
      b = point(e)
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(a.x - b.x),
      h: Math.abs(a.y - b.y),
    }
  }
  function clear() {
    drag.current = undefined
    setBox(undefined)
  }
  function finish(e: PointerEvent<HTMLCanvasElement>) {
    if (!drag.current) return
    const { blocks } = drag.current
    const r = rect(e)
    clear()
    if (Math.hypot(r.w, r.h) < 5) {
      const { x, y } = point(e)
      const hit = blocks.findLast((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
      pick(hit ? [hit.note] : [], e.shiftKey)
      return
    }
    const hits = blocks.filter(
      (b) =>
        b.x + b.w / 2 >= r.x && b.x + b.w / 2 <= r.x + r.w && b.y < r.y + r.h && b.y + b.h > r.y,
    )
    pick(
      hits.map((b) => b.note).sort((a, b) => a.start - b.start || a.midi - b.midi),
      false,
    )
  }
  return (
    <div className="piano-roll">
      <div className="waterfall">
        <canvas
          ref={canvas}
          aria-label={t.falling}
          onPointerDown={(e) => {
            if (!move || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { ...point(e), blocks: blocks.current }
          }}
          onPointerMove={(e) => {
            if (drag.current) setBox(rect(e))
          }}
          onPointerUp={finish}
          onPointerCancel={clear}
        />
        {box && (
          <div
            className="marquee"
            style={{
              position: 'absolute',
              left: box.x,
              top: box.y,
              width: box.w,
              height: box.h,
            }}
          />
        )}
      </div>
      {keys}
    </div>
  )
}
