import { useProviders } from './Providers'
import { useCallback, useEffect, useRef, useState, useMemo, useLayoutEffect, memo } from 'react'
import type { ReactNode, Dispatch, SetStateAction, PointerEvent } from 'react'
import type { Viewport } from './session'
import { alignSourcePoints } from '../music/sourcePoints'
import { describeMarks, readSigns, type Region, type Sign } from '../music/signs'
import { Assistant } from './Assistant'
import { SignDetails } from './SignDetails'
import type { Review } from './useReview'
import { X, MessageCircle } from 'lucide-react'
import DOMPurify from 'dompurify'
import type { Note, Score } from '../music/score'
import { label, type Lang, type Strings } from '../i18n'

export type View = 'score' | 'source' | 'both' | 'falling'
type Props = {
  performing: boolean
  roll?: ReactNode
  bpm: number
  chat: boolean
  onChat: (open: boolean) => void
  review: Review
  title: string
  score: Score
  view: View
  zoom: number
  setZoom: Dispatch<SetStateAction<number>>
  hideWritten: boolean
  guide?: Sign
  setGuide: (guide: Sign | undefined) => void
  viewport: Viewport
  fingers?: ReadonlyMap<string, Sign>
  names: Lang | null
  t: Strings
  demo: boolean
  selected: Note[]
  signs: Sign[]
  currentRests: Sign[]
  active: Note[]
  playing: boolean
  onPick: (notes: Note[], extend: boolean, signs?: Sign[]) => void
}

function cleanSVG(markup: string) {
  const svg = DOMPurify.sanitize(markup, {
    USE_PROFILES: { svg: true },
    ADD_TAGS: ['use'],
    FORBID_TAGS: ['image', 'a', 'foreignObject', 'animate', 'set', 'style'],
    RETURN_DOM_FRAGMENT: true,
  })
  if (!svg) return document.createDocumentFragment()
  for (const use of svg.querySelectorAll('use')) {
    const ref = use.getAttribute('href') || use.getAttribute('xlink:href')
    if (!ref?.startsWith('#')) use.remove()
  }
  return svg
}

type Drawing = { pages: string[]; meta: Map<string, Element> }
type Marking = { sign: Sign; x: number; y: number; width: number; height: number }

// Fit chord names into lanes outside the staff. Keep each label centred over
// its note, moving it vertically only when it would collide with its neighbour.
function packLabels(el: HTMLElement) {
  const labels = Array.from(el.querySelectorAll<HTMLElement>('.note-label'))
  const rects = labels.map((label) => label.getBoundingClientRect())
  // Engraved fingerings can sit outside the staff, in the same lane as note names.
  const occupied: { left: number; right: number; top: number; bottom: number }[] = Array.from(
    el.querySelectorAll('.symbol[data-kind="fingering"], .symbol[data-kind="fermata"]'),
    (mark) => mark.getBoundingClientRect(),
  )
  const targets = labels.map((label, i) => {
    const r = rects[i]
    const dir = label.classList.contains('above') ? -1 : 1
    const x = r.left,
      right = r.right
    let top = r.top - Number(label.dataset.lift ?? 0)
    const initial = top
    for (let lane = 0; lane < 8; lane++) {
      if (
        !occupied.some(
          (a) =>
            a.left < right + 2 &&
            a.right > x - 2 &&
            a.top < top + r.height + 1 &&
            a.bottom > top - 1,
        )
      )
        break
      top += dir * (r.height + 2)
    }
    occupied.push({ left: x, right, top, bottom: top + r.height })
    return top - initial
  })
  labels.forEach((label, i) => {
    label.dataset.lift = String(targets[i])
    label.style.translate = '0 ' + targets[i] + 'px'
  })
}
type Hit = { n: Note; x: number; y: number; labelY: number }
type Register = (paper: HTMLElement, hits: Hit[], symbols: Marking[]) => () => void
type SurfaceProps = {
  performing?: boolean
  register: Register
  notes: Note[]
  score: Score
  meta?: Map<string, Element>
  onSign: (sign: Sign) => void
  hideWritten?: boolean
  markup?: string
  image?: string
  demo?: boolean
  fingers?: ReadonlyMap<string, Sign>
  names: Lang | null
  lang: Lang
  t: Strings
}
const Surface = memo(function Surface({
  performing,
  register,
  notes,
  markup,
  image,
  demo,
  names,
  fingers,
  hideWritten,
  lang,
  t,
  score,
  meta,
  onSign,
}: SurfaceProps) {
  const paper = useRef<HTMLDivElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [marks, setSymbols] = useState<Marking[]>([])
  const symbols = useMemo(
    () => (hideWritten ? marks.filter((m) => !m.sign.fingering) : marks),
    [marks, hideWritten],
  )
  const [hits, setHits] = useState<Hit[]>([])
  useLayoutEffect(() => {
    return register(paper.current!, hits, symbols)
  }, [register, hits, symbols, fingers])
  useLayoutEffect(() => {
    const el = ref.current!
    if (!markup) return
    el.replaceChildren(cleanSVG(markup))
    const parent = el.getBoundingClientRect()
    if (!parent.width) return
    const signs: Marking[] = []
    for (const { item, sign } of describeMarks(el, score, meta!, t, lang)) {
      const r = item.getBoundingClientRect()
      if (!r.width || (!r.height && sign.kind !== 'beam')) continue
      signs.push({
        sign,
        x: ((r.left + r.width / 2 - parent.left) * 100) / parent.width,
        y: ((r.top + r.height / 2 - parent.top) * 100) / parent.height,
        width: (r.width * 100) / parent.width,
        height: (r.height * 100) / parent.height,
      })
    }
    // Small signs should win over a large overlapping phrase arc.
    setSymbols(signs.sort((a, b) => b.width * b.height - a.width * a.height))
    const byId = new Map(notes.map((n) => [n.id, n]))
    const points: Hit[] = []
    const edges = new Map<Element, number>()
    for (const head of el.querySelectorAll<SVGGElement>('g.note > g.notehead')) {
      const n = byId.get(head.parentElement!.id)
      if (!n) continue
      const r = head.getBoundingClientRect()
      const staff = head.closest('.staff')
      const system = head.closest('.system')
      const key = system?.querySelectorAll('.staff')[n.staff - 1] || staff
      if (key && !edges.has(key)) {
        // Place names beyond stems, flags and ledger lines, along one row per staff.
        const staves = system
          ? Array.from(system.querySelectorAll('.measure'))
              .map((m) => m.querySelectorAll('.staff')[n.staff - 1])
              .filter(Boolean)
          : [key]
        const extents = staves.map((s) => s.getBoundingClientRect())
        edges.set(
          key,
          n.staff === 1
            ? Math.min(...extents.map((s) => s.top))
            : Math.max(...extents.map((s) => s.bottom)),
        )
      }
      const labelY = key ? edges.get(key)! : r.top
      points.push({
        n,
        x: ((r.left + r.width / 2 - parent.left) / parent.width) * 100,
        y: ((r.top + r.height / 2 - parent.top) / parent.height) * 100,
        labelY: ((labelY - parent.top) / parent.height) * 100,
      })
    }
    setHits(points)
  }, [markup, notes, meta, score, t, lang])
  useLayoutEffect(() => {
    const el = ref.current?.parentElement
    if (!el || (!names && !fingers) || !hits.length) return
    const place = () => packLabels(el)
    place()
    const resize = new ResizeObserver(place)
    resize.observe(el)
    void document.fonts.ready.then(() => {
      if (el.isConnected) place()
    })
    return () => resize.disconnect()
  }, [names, fingers, hits, hideWritten])
  // One label per chord and staff.
  const labels = useMemo(() => {
    const groups = new Map<string, Hit[]>()
    for (const p of hits) {
      const k = p.n.start + '-' + p.n.staff
      const group = groups.get(k) || []
      group.push(p)
      groups.set(k, group)
    }
    return Array.from(groups.values())
  }, [hits])
  return (
    <div className="paper" ref={paper} inert={performing}>
      {image ? (
        <img
          draggable="false"
          src={image}
          alt={t.source}
          onLoad={(e) => {
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget
            const points = notes
              .filter((n) => n.point)
              .map((n) => ({
                n,
                x: (n.point![0] / w) * 100,
                y: (n.point![1] / h) * 100,
                labelY: 0,
              }))
            if (!demo) alignSourcePoints(e.currentTarget, points)
            setHits(points)
          }}
        />
      ) : (
        <div ref={ref} className="engraving" />
      )}
      {symbols.map(({ sign, x, y, width, height }, i) => (
        <button
          key={i}
          type="button"
          data-kind={sign.kind}
          data-code={sign.code}
          data-mark={sign.id}
          onClick={() => onSign(sign)}
          className="symbol"
          style={{ left: x + '%', top: y + '%', width: width + '%', height: height + '%' }}
          title={sign.title}
          aria-label={sign.title}
        />
      ))}
      {hits.map(({ n, x, y }) => (
        <button
          key={n.id}
          className={'hit hand' + n.staff}
          data-id={n.id}
          style={{ left: x + '%', top: y + '%' }}
          aria-label={label(n, lang) + n.octave + ' · ' + t.bar + ' ' + n.bar}
          title={label(n, lang) + n.octave + ' · ' + t.bar + ' ' + n.bar}
        />
      ))}
      {(names || fingers) &&
        !image &&
        labels.map((group) => {
          if (!names && !group.some(({ n }) => fingers?.has(n.id))) return null
          const upper = group[0].n.staff === 1
          const top = (upper ? Math.min : Math.max)(...group.map((h) => h.labelY))
          const ordered = group.slice().sort((a, b) => b.n.midi - a.n.midi)
          return (
            <span
              key={group[0].n.id}
              className={'note-label ' + (upper ? 'above' : 'below')}
              style={{ left: group[0].x + '%', top: top + '%' }}
            >
              {ordered.map(({ n }) => {
                const sign = fingers?.get(n.id)
                return (
                  <span key={n.id}>
                    {names && label(n, names)}
                    {sign?.fingering && (
                      <button
                        type="button"
                        className={
                          'note-finger' + (sign.fingering.source === 'scan' ? ' from-original' : '')
                        }
                        data-kind={sign.kind}
                        data-code={sign.code}
                        data-mark={sign.id}
                        data-note={n.id}
                        title={sign.title}
                        aria-label={sign.title + ' · ' + label(n, lang) + n.octave}
                        onClick={() => onSign(sign)}
                      >
                        {sign.fingering.number}
                      </button>
                    )}
                  </span>
                )
              })}
            </span>
          )
        })}
    </div>
  )
})

type Drag = {
  image?: HTMLImageElement
  symbol?: HTMLButtonElement
  x: number
  y: number
  toX: number
  toY: number
  extend: boolean
  id?: string
}
function revealNotes(el: HTMLElement, nodes: Map<string, HTMLElement>, notes: Note[]) {
  const targets = notes.map((n) => nodes.get(n.id)).filter((n): n is HTMLElement => !!n)
  if (!targets.length) return
  const box = el.getBoundingClientRect()
  const rects = targets.map((t) => t.getBoundingClientRect())
  const left = Math.min(...rects.map((r) => r.left)),
    right = Math.max(...rects.map((r) => r.right))
  const top = Math.min(...rects.map((r) => r.top)),
    bottom = Math.max(...rects.map((r) => r.bottom))
  // When two systems overlap in time, follow the newly struck note.
  const y = bottom - top > box.height - 50 ? rects[0].top : (top + bottom) / 2
  const x = right - left > box.width - 30 ? rects[0].left : (left + right) / 2
  if (top < box.top + 18 || bottom > box.bottom - 24)
    el.scrollTop += y - box.top - box.height * 0.46
  if (left < box.left + 10 || right > box.right - 10)
    el.scrollLeft += x - box.left - box.width * 0.4
}

function Panel({
  p,
  original,
  drawings,
  onSign,
  onRegion,
  lang,
}: {
  p: Props
  original: boolean
  drawings: Drawing[]
  onSign: (s: Sign) => void
  onRegion: (r: Region) => void
  lang: Lang
}) {
  const { score, zoom, setZoom, viewport, active, selected, t } = p
  const container = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | undefined>(undefined)
  const pan = useRef<{ x: number; y: number } | undefined>(undefined)
  const pane = original ? 'source' : 'score'
  const pending = useRef(viewport[pane])
  const wheelAnchor = useRef<(() => void) | undefined>(undefined)
  const marquee = useRef<HTMLDivElement>(null)
  const pages = useRef(new Map<HTMLElement, { hits: Hit[]; symbols: Marking[] }>())
  const marks = useRef(new Map<string, Set<HTMLElement>>())
  const nodes = useRef(new Map<string, HTMLElement>())
  const notes = useMemo(() => new Map(score.notes.map((n) => [n.id, n])), [score])
  const { signs, currentRests } = p
  const state = useRef({ selected, active, signs, currentRests })
  state.current = { selected, active, signs, currentRests }
  // A restored scroll offset is meaningful only after all pages have their height.
  useLayoutEffect(() => {
    const el = container.current!
    const position = pending.current
    if (!position) return
    function restore() {
      if (original) {
        if (Array.from(el.querySelectorAll('img')).some((img) => !img.complete)) return
      } else if (drawings.filter(Boolean).length !== score.pages.length) return
      el.scrollTo(
        position!.x * (el.scrollWidth - el.clientWidth),
        position!.y * (el.scrollHeight - el.clientHeight),
      )
      pending.current = undefined
    }
    restore()
    if (original && pending.current) {
      el.addEventListener('load', restore, true)
      el.addEventListener('error', restore, true)
      return () => {
        el.removeEventListener('load', restore, true)
        el.removeEventListener('error', restore, true)
      }
    }
  }, [original, drawings, score])

  useEffect(() => {
    const el = container.current!
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey) return
      e.preventDefault()
      if (!e.deltaY || pan.current || drag.current) return
      const step = e.deltaY < 0 ? 10 : -10
      if (zoom + step < 60 || zoom + step > 220) return
      const page = (e.target as Element).closest('.paper') ?? el.querySelector('.sheets')!
      const before = page.getBoundingClientRect()
      if (!before.width || !before.height) return
      const x = (e.clientX - before.left) / before.width
      const y = (e.clientY - before.top) / before.height
      wheelAnchor.current = () => {
        const after = page.getBoundingClientRect()
        el.scrollBy(
          after.left + x * after.width - e.clientX,
          after.top + y * after.height - e.clientY,
        )
      }
      setZoom((value) => Math.max(60, Math.min(220, value + step)))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [setZoom, zoom])
  useLayoutEffect(() => {
    wheelAnchor.current?.()
    wheelAnchor.current = undefined
  }, [zoom])
  const paintSigns = useCallback((list: Sign[], name: string, on: boolean) => {
    for (const sign of list)
      marks.current.get(sign.id)?.forEach((el) => el.classList.toggle(name, on))
  }, [])
  const register = useCallback<Register>(
    (paper, hits, symbols) => {
      // Normalized positions stay valid across scrolling, zoom and panel resizing.
      pages.current.set(paper, { hits, symbols })
      const buttons = paper.querySelectorAll<HTMLElement>('[data-mark]')
      for (const el of buttons) {
        const id = el.dataset.mark!
        const group = marks.current.get(id) ?? new Set<HTMLElement>()
        group.add(el)
        marks.current.set(id, group)
      }
      paintSigns(state.current.signs, 'selected', true)
      paintSigns(state.current.currentRests, 'sounding', true)
      const targets = paper.querySelectorAll<HTMLElement>('.hit')
      for (const node of targets) nodes.current.set(node.dataset.id!, node)
      for (const n of state.current.selected) nodes.current.get(n.id)?.classList.add('selected')
      for (const n of state.current.active) nodes.current.get(n.id)?.classList.add('sounding')
      return () => {
        pages.current.delete(paper)
        for (const el of buttons) {
          const id = el.dataset.mark!
          const group = marks.current.get(id)
          group?.delete(el)
          if (!group?.size) marks.current.delete(id)
        }
        for (const node of targets) nodes.current.delete(node.dataset.id!)
      }
    },
    [paintSigns],
  )
  useLayoutEffect(() => {
    paintSigns(signs, 'selected', true)
    return () => paintSigns(signs, 'selected', false)
  }, [signs, paintSigns])
  useLayoutEffect(() => {
    paintSigns(currentRests, 'sounding', true)
    return () => paintSigns(currentRests, 'sounding', false)
  }, [currentRests, paintSigns])
  useLayoutEffect(() => {
    const el = container.current!
    const resize = new ResizeObserver(() => {
      const { active, selected } = state.current
      if (!drag.current && !pan.current)
        revealNotes(el, nodes.current, active.length ? active : selected.slice(0, 1))
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [])
  useLayoutEffect(() => {
    const map = nodes.current
    for (const n of selected) map.get(n.id)?.classList.add('selected')
    return () => {
      for (const n of selected) map.get(n.id)?.classList.remove('selected')
    }
  }, [selected])
  useLayoutEffect(() => {
    const map = nodes.current
    for (const n of active) map.get(n.id)?.classList.add('sounding')
    if (!drag.current && !pan.current)
      revealNotes(container.current!, map, active.length ? active : selected.slice(0, 1))
    return () => {
      for (const n of active) map.get(n.id)?.classList.remove('sounding')
    }
  }, [active, selected, drawings])
  function start(e: PointerEvent<HTMLDivElement>) {
    if (p.performing && e.button !== 2) return
    const el = e.currentTarget
    const box = el.getBoundingClientRect()
    const x = e.clientX - box.left - el.clientLeft,
      y = e.clientY - box.top - el.clientTop
    if (x < 0 || y < 0 || x >= el.clientWidth || y >= el.clientHeight) return
    if (e.button === 2) {
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      el.classList.add('panning')
      pan.current = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop }
      return
    }
    if (e.button !== 0) return
    const symbol =
      (e.target as Element).closest<HTMLButtonElement>('button[data-mark]') ?? undefined
    const id = (e.target as HTMLElement).closest<HTMLElement>('.hit')?.dataset.id
    e.currentTarget.setPointerCapture(e.pointerId)
    const image = original
      ? ((e.target as HTMLElement).closest('.paper')?.querySelector('img') ?? undefined)
      : undefined
    drag.current = {
      image,
      symbol,
      x: e.clientX,
      y: e.clientY,
      toX: e.clientX,
      toY: e.clientY,
      id,
      extend: e.shiftKey,
    }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (pan.current) {
      e.currentTarget.scrollTo(pan.current.x - e.clientX, pan.current.y - e.clientY)
      return
    }
    const d = drag.current
    if (!d) return
    d.toX = e.clientX
    d.toY = e.clientY
    const box = marquee.current!
    box.hidden = Math.hypot(d.toX - d.x, d.toY - d.y) <= 5
    if (box.hidden) return
    Object.assign(box.style, {
      left: Math.min(d.x, d.toX) + 'px',
      top: Math.min(d.y, d.toY) + 'px',
      width: Math.abs(d.x - d.toX) + 'px',
      height: Math.abs(d.y - d.toY) + 'px',
    })
  }
  function cancel() {
    pan.current = undefined
    container.current?.classList.remove('panning')
    drag.current = undefined
    marquee.current!.hidden = true
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    if (pan.current) {
      // The last move can be coalesced into pointerup during a quick drag.
      move(e)
      return cancel()
    }
    const d = drag.current
    if (!d) return
    cancel()
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) <= 5) {
      // The scroll pane captures the pointer so a drag may start on a marking.
      if (d.symbol) return d.symbol.click()
      const note = d.id && notes.get(d.id)
      p.onPick(note ? [note] : [], d.extend)
      return
    }
    const chosen: Note[] = []
    const picked = new Map<string, Sign>()
    let region: Region | undefined
    for (const [paper, { hits, symbols }] of pages.current) {
      // A crop belongs to one original image even if the pointer leaves that page.
      if (d.image && d.image.parentElement !== paper) continue
      const r = paper.getBoundingClientRect()
      const x = Math.max(0, (Math.min(d.x, e.clientX) - r.x) / r.width)
      const y = Math.max(0, (Math.min(d.y, e.clientY) - r.y) / r.height)
      const right = Math.min(1, (Math.max(d.x, e.clientX) - r.x) / r.width)
      const bottom = Math.min(1, (Math.max(d.y, e.clientY) - r.y) / r.height)
      if (right <= x || bottom <= y) continue
      // Use the same centre rule as noteheads. A long arc touching a corner
      // should not select the entire phrase. Split marks share a semantic ID.
      const inside = (h: { x: number; y: number }) =>
        h.x >= x * 100 && h.x <= right * 100 && h.y >= y * 100 && h.y <= bottom * 100
      for (const h of hits) if (inside(h)) chosen.push(h.n)
      if (!original) {
        for (const m of symbols) if (inside(m)) picked.set(m.sign.id, m.sign)
        // Labels can move between rows after zoom or font loading. Read their
        // final centres only on release, never during scrolling or dragging.
        if (p.fingers)
          for (const button of paper.querySelectorAll<HTMLElement>('.note-finger')) {
            const rect = button.getBoundingClientRect()
            if (
              !inside({
                x: ((rect.left + rect.width / 2 - r.left) / r.width) * 100,
                y: ((rect.top + rect.height / 2 - r.top) / r.height) * 100,
              })
            )
              continue
            const sign = p.fingers.get(button.dataset.note!)
            if (sign) picked.set(sign.id, sign)
          }
      }
      if (d.image && (right - x) * r.width > 5 && (bottom - y) * r.height > 5) {
        const page = Number(paper.closest<HTMLElement>('.page')!.dataset.page)
        region = { page, x, y, w: right - x, h: bottom - y }
      }
    }
    p.onPick(
      chosen.sort((a, b) => a.start - b.start || a.midi - b.midi),
      false,
      [...picked.values()].sort((a, b) => a.bar - b.bar || (a.at ?? -1) - (b.at ?? -1)),
    )
    if (region) onRegion(region)
  }
  return (
    <div
      className="paper-scroll"
      ref={container}
      onContextMenu={(e) => e.preventDefault()}
      onScroll={(e) => {
        if (pending.current) return
        const el = e.currentTarget
        viewport[pane] = {
          x: el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth),
          y: el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight),
        }
      }}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        const id = (e.target as HTMLElement).dataset.id
        const note = id && notes.get(id)
        if (note) p.onPick([note], e.shiftKey)
      }}
    >
      <div className="sheets" style={{ width: zoom + '%' }}>
        {score.pages.map((page, i) => (
          <div className="page" key={i} data-page={i}>
            {score.pages.length > 1 && (
              <div className="page-number">
                {t.page} {i + 1}
              </div>
            )}
            {original && page.image ? (
              <Surface
                register={register}
                score={score}
                onSign={onSign}
                image={page.image}
                demo={p.demo}
                notes={page.notes}
                names={null}
                lang={lang}
                t={t}
              />
            ) : (
              drawings[i]?.pages.map((markup, j) => (
                <Surface
                  register={register}
                  key={j}
                  score={score}
                  meta={drawings[i].meta}
                  onSign={onSign}
                  performing={p.performing}
                  markup={markup}
                  notes={page.notes}
                  names={p.names}
                  fingers={p.fingers}
                  hideWritten={p.hideWritten}
                  lang={lang}
                  t={t}
                />
              ))
            )}
          </div>
        ))}
      </div>
      <div ref={marquee} className="marquee" hidden />
    </div>
  )
}

export function ScoreView(p: Props & { lang: Lang }) {
  const { chatEnabled } = useProviders()
  const { guide, setGuide } = p
  const [region, setRegion] = useState<Region>()
  const root = useRef<HTMLElement>(null)
  function clear() {
    setGuide(undefined)
    setRegion(undefined)
  }
  const current = useRef(p)
  current.current = p
  const onSign = useCallback((sign: Sign) => {
    if (current.current.selected.length || current.current.signs.length)
      current.current.onPick([], false)
    setGuide(sign)
    setRegion(undefined)
  }, [])
  function onRegion(value: Region) {
    setGuide(undefined)
    setRegion(value)
  }
  const panel = {
    ...p,
    onPick: (notes: Note[], extend: boolean, signs?: Sign[]) => {
      clear()
      p.onPick(notes, extend, signs)
    },
  }
  useEffect(clear, [p.view, p.score, p.t, p.lang, p.performing])
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') clear()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])
  const [drawings, setDrawings] = useState<Drawing[]>([])
  useLayoutEffect(() => {
    const el = root.current!
    if (!guide) return
    const ids = new Set(guide.ids)
    const paint = () => {
      for (const node of el.querySelectorAll<HTMLElement>('.hit,[data-mark]'))
        node.classList.toggle(
          'related',
          !!guide && (node.dataset.mark === guide.id || ids.has(node.dataset.id!)),
        )
    }
    paint()
    const watcher = new MutationObserver(paint)
    watcher.observe(el, { subtree: true, childList: true })
    return () => {
      watcher.disconnect()
      for (const node of el.querySelectorAll('.related')) node.classList.remove('related')
    }
  }, [guide])
  const [error, setError] = useState(false)
  useEffect(() => {
    setDrawings([])
    setError(false)
    const worker = new Worker(new URL('../music/engrave.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      if (data.error) setError(true)
      else
        setDrawings((prev) => {
          const pages = prev.slice()
          pages[data.index] = { pages: data.pages, meta: readSigns(data.mei) }
          return pages
        })
    }
    worker.onerror = () => setError(true)
    p.score.pages.forEach(({ xml }, index) => worker.postMessage({ xml, index, demo: p.demo }))
    return () => worker.terminate()
  }, [p.score, p.demo])
  function locate(bar: number) {
    const ids = new Set(p.score.notes.filter((n) => n.bar === bar).map((n) => n.id))
    for (const panel of root.current!.querySelectorAll<HTMLElement>('.paper-scroll')) {
      const targets = Array.from(panel.querySelectorAll<HTMLElement>('.hit')).filter((n) =>
        ids.has(n.dataset.id!),
      )
      targets[0]?.scrollIntoView({ block: 'center', inline: 'nearest' })
      for (const target of targets)
        target.animate(
          [
            { backgroundColor: '#ffb644', outline: '2px solid #b25b10' },
            { backgroundColor: 'transparent' },
          ],
          { duration: 2300 },
        )
    }
  }
  return (
    <section
      ref={root}
      className={'score-view ' + p.view}
      data-hide-written={p.hideWritten || undefined}
    >
      {(guide || region) && !p.chat && (
        <aside className="guide" role="status">
          <button title={p.t.close} onClick={clear}>
            <X />
          </button>
          {guide ? (
            <SignDetails sign={guide} t={p.t} />
          ) : (
            <>
              <strong>{p.t.signs.area}</strong>
              <small>
                {' '}
                · {p.t.page} {(region?.page ?? 0) + 1}
              </small>
            </>
          )}
          {chatEnabled && (
            <button className="ask-sign" onClick={() => p.onChat(true)}>
              <MessageCircle />
              {p.t.signs.ask}
            </button>
          )}
        </aside>
      )}
      {p.roll}
      {(p.view === 'source' || p.view === 'both') && (
        <Panel
          onSign={onSign}
          onRegion={onRegion}
          p={panel}
          original
          drawings={drawings}
          lang={p.lang}
        />
      )}
      {(p.view === 'score' || p.view === 'both') &&
        (error ? (
          <p className="center">{p.t.invalid}</p>
        ) : !drawings[0] ? (
          <p className="center">{p.t.loading}</p>
        ) : (
          <Panel
            onSign={onSign}
            onRegion={onRegion}
            p={panel}
            original={false}
            drawings={drawings}
            lang={p.lang}
          />
        ))}
      <Assistant
        bpm={p.bpm}
        locate={locate}
        open={p.chat}
        close={() => p.onChat(false)}
        review={p.review}
        title={p.title}
        score={p.score}
        t={p.t}
        lang={p.lang}
        topic={{
          sign: guide,
          signs: guide || region ? undefined : p.signs,
          region,
          notes: guide ? p.score.notes.filter((n) => guide.ids.includes(n.id)) : p.selected,
        }}
      />
    </section>
  )
}
