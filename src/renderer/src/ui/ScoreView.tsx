import { useEffect, useRef, useState, useMemo, useLayoutEffect, memo } from 'react'
import type { PointerEvent } from 'react'
import { X } from 'lucide-react'
import DOMPurify from 'dompurify'
import type { Note, Score } from '../music/score'
import { label, type Lang, type Strings } from '../i18n'

export type View = 'score' | 'source' | 'both'
type Props = {
  score: Score
  view: View
  zoom: number
  names: Lang | null
  t: Strings
  demo: boolean
  selected: Note[]
  active: Note[]
  playing: boolean
  onPick: (notes: Note[], extend: boolean) => void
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

type SymbolKind = keyof Strings['guide']
type Marking = { kind: SymbolKind; x: number; y: number; width: number; height: number }

function markings(el: HTMLElement, rect: DOMRect, guide: Strings['guide']) {
  const marks: Marking[] = []
  for (const kind of Object.keys(guide) as SymbolKind[]) {
    for (const item of el.querySelectorAll('g.' + kind)) {
      // SMuFL E044 is the repeat dot. Ordinary barlines have no guide entry.
      if (
        kind === 'barLine' &&
        !Array.from(item.querySelectorAll('use')).some((u) =>
          (u.getAttribute('href') || u.getAttribute('xlink:href'))?.startsWith('#E044-'),
        )
      )
        continue
      const r = item.getBoundingClientRect()
      if (!r.width || !r.height) continue
      marks.push({
        kind,
        x: ((r.left - rect.left) / rect.width) * 100,
        y: ((r.top - rect.top) / rect.height) * 100,
        width: (r.width / rect.width) * 100,
        height: (r.height / rect.height) * 100,
      })
    }
  }
  return marks
}

type Hit = { n: Note; x: number; y: number; labelY: number }
type SurfaceProps = {
  notes: Note[]
  markup?: string
  image?: string
  names: Lang | null
  lang: Lang
  t: Strings
}
const Surface = memo(function Surface({ notes, markup, image, names, lang, t }: SurfaceProps) {
  const ref = useRef<HTMLDivElement>(null)
  const [symbols, setSymbols] = useState<Marking[]>([])
  const [hits, setHits] = useState<Hit[]>([])
  useLayoutEffect(() => {
    const el = ref.current!
    if (!markup) return
    el.replaceChildren(cleanSVG(markup))
    const parent = el.getBoundingClientRect()
    if (!parent.width) return
    setSymbols(markings(el, parent, t.guide))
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
  }, [markup, notes])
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
    <div className="paper">
      {image ? (
        <img
          draggable="false"
          src={image}
          alt={t.source}
          onLoad={(e) => {
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget
            setHits(
              notes
                .filter((n) => n.point)
                .map((n) => ({ n, x: (n.point![0] / w) * 100, y: (n.point![1] / h) * 100, labelY: 0 })),
            )
          }}
        />
      ) : (
        <div ref={ref} className="engraving" />
      )}
      {symbols.map(({ kind, x, y, width, height }, i) => (
        <button
          key={i}
          type="button"
          data-kind={kind}
          className="symbol"
          style={{ left: x + '%', top: y + '%', width: width + '%', height: height + '%' }}
          title={t.guide[kind][0]}
          aria-label={t.guide[kind][0]}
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
      {names &&
        !image &&
        labels.map((group) => {
          const upper = group[0].n.staff === 1
          const top = (upper ? Math.min : Math.max)(...group.map((h) => h.labelY))
          const ordered = group.slice().sort((a, b) => b.n.midi - a.n.midi)
          return (
            <span
              key={group[0].n.id}
              className={'note-label ' + (upper ? 'above' : 'below')}
              style={{ left: group[0].x + '%', top: top + '%' }}
            >
              {ordered.map((p) => label(p.n, names)).join(' ')}
            </span>
          )
        })}
    </div>
  )
})

type Drag = { x: number; y: number; toX: number; toY: number; extend: boolean; id?: string }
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
  if (top < box.top + 18 || bottom > box.bottom - 24) el.scrollTop += y - box.top - box.height * 0.46
  if (left < box.left + 10 || right > box.right - 10) el.scrollLeft += x - box.left - box.width * 0.4
}

function Panel({
  p,
  original,
  drawings,
  lang,
}: {
  p: Props
  original: boolean
  drawings: string[][]
  lang: Lang
}) {
  const { score, zoom, active, selected, t } = p
  const container = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag>()
  const moved = drag && Math.hypot(drag.toX - drag.x, drag.toY - drag.y) > 5
  const nodes = useRef(new Map<string, HTMLElement>())
  const state = useRef({ selected, active })
  state.current = { selected, active }
  useLayoutEffect(() => {
    const el = container.current!
    const reveal = () => {
      const { active, selected } = state.current
      revealNotes(el, nodes.current, active.length ? active : selected.slice(0, 1))
    }
    const update = () => {
      const map = new Map<string, HTMLElement>()
      el.querySelectorAll<HTMLElement>('.hit').forEach((h) => map.set(h.dataset.id!, h))
      nodes.current = map
      for (const n of state.current.selected) map.get(n.id)?.classList.add('selected')
      for (const n of state.current.active) map.get(n.id)?.classList.add('sounding')
      reveal()
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(el, { childList: true, subtree: true })
    const resize = new ResizeObserver(reveal)
    resize.observe(el)
    return () => {
      observer.disconnect()
      resize.disconnect()
    }
  }, [])
  useLayoutEffect(() => {
    const el = container.current!
    for (const h of el.querySelectorAll('.selected,.sounding'))
      h.classList.remove('selected', 'sounding')
    for (const n of selected) nodes.current.get(n.id)?.classList.add('selected')
    for (const n of active) nodes.current.get(n.id)?.classList.add('sounding')
    if (!drag) revealNotes(el, nodes.current, active.length ? active : selected.slice(0, 1))
  }, [active, selected, drawings, zoom])
  function start(e: PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('.symbol')) return
    if (
      e.button !== 0 ||
      e.clientX > e.currentTarget.getBoundingClientRect().left + e.currentTarget.clientWidth
    )
      return
    const id = (e.target as HTMLElement).closest<HTMLElement>('.hit')?.dataset.id
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ x: e.clientX, y: e.clientY, toX: e.clientX, toY: e.clientY, id, extend: e.shiftKey })
  }
  function finish() {
    if (!drag) return
    setDrag(undefined)
    if (!moved) {
      p.onPick(
        score.notes.filter((n) => n.id === drag.id),
        drag.extend,
      )
      return
    }
    p.onPick(
      score.notes.filter((n) => {
        const box = nodes.current.get(n.id)?.getBoundingClientRect()
        if (!box) return false
        const x = box.left + box.width / 2,
          y = box.top + box.height / 2
        return (
          x >= Math.min(drag.x, drag.toX) &&
          x <= Math.max(drag.x, drag.toX) &&
          y >= Math.min(drag.y, drag.toY) &&
          y <= Math.max(drag.y, drag.toY)
        )
      }),
      false,
    )
  }
  return (
    <div
      className="paper-scroll"
      ref={container}
      onPointerDown={start}
      onPointerMove={(e) => {
        if (drag) setDrag({ ...drag, toX: e.clientX, toY: e.clientY })
      }}
      onPointerUp={finish}
      onPointerCancel={() => setDrag(undefined)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.target as HTMLElement).classList.contains('hit'))
          p.onPick(
            score.notes.filter((n) => n.id === (e.target as HTMLElement).dataset.id),
            e.shiftKey,
          )
      }}
    >
      <div className="sheets" style={{ width: zoom + '%' }}>
        {score.pages.map((page, i) => (
          <div className="page" key={i}>
            {score.pages.length > 1 && (
              <div className="page-number">
                {t.page} {i + 1}
              </div>
            )}
            {original && page.image ? (
              <Surface image={page.image} notes={page.notes} names={null} lang={lang} t={t} />
            ) : (
              drawings[i]?.map((markup, j) => (
                <Surface key={j} markup={markup} notes={page.notes} names={p.names} lang={lang} t={t} />
              ))
            )}
          </div>
        ))}
      </div>
      {drag && moved && (
        <div
          className="marquee"
          style={{
            top: Math.min(drag.y, drag.toY),
            left: Math.min(drag.x, drag.toX),
            width: Math.abs(drag.x - drag.toX),
            height: Math.abs(drag.y - drag.toY),
          }}
        />
      )}
    </div>
  )
}

export function ScoreView(p: Props & { lang: Lang }) {
  const [guide, setGuide] = useState<SymbolKind>()
  useEffect(() => {
    setGuide(undefined)
  }, [p.view, p.selected])
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') setGuide(undefined)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [])
  const [drawings, setDrawings] = useState<string[][]>([])
  const [error, setError] = useState(false)
  useEffect(() => {
    const worker = new Worker(new URL('../music/engrave.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      if (data.error) setError(true)
      else
        setDrawings((prev) => {
          const pages = prev.slice()
          pages[data.index] = data.pages
          return pages
        })
    }
    worker.onerror = () => setError(true)
    p.score.pages.forEach(({ xml }, index) => worker.postMessage({ xml, index, demo: p.demo }))
    return () => worker.terminate()
  }, [p.score, p.demo])
  return (
    <section
      className={'score-view ' + p.view}
      onClick={(e) => {
        const symbol = (e.target as HTMLElement).closest<HTMLElement>('.symbol')
        if (symbol) setGuide(symbol.dataset.kind as SymbolKind)
      }}
    >
      {guide && (
        <aside className="guide" role="status">
          <button title={p.t.close} onClick={() => setGuide(undefined)}>
            <X />
          </button>
          <strong>{p.t.guide[guide][0]}</strong>
          <p>{p.t.guide[guide][1]}</p>
        </aside>
      )}
      {p.view !== 'score' && <Panel p={p} original drawings={drawings} lang={p.lang} />}
      {p.view !== 'source' &&
        (error ? (
          <p className="center">{p.t.invalid}</p>
        ) : !drawings[0] ? (
          <p className="center">{p.t.loading}</p>
        ) : (
          <Panel p={p} original={false} drawings={drawings} lang={p.lang} />
        ))}
    </section>
  )
}
