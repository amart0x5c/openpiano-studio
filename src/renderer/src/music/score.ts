import type { Piece } from '../../../shared/studio'

export type RhythmEvent = {
  bar: number
  staff: number
  voice: string
  start: number
  length: number
  written?: string
}
export type Rest = RhythmEvent & { id: string }
export type Note = RhythmEvent & {
  id: string
  midi: number
  step: number
  alter: number
  octave: number
  finger?: number
  tuplet?: boolean
  tieStart: boolean
  tieStop: boolean
  accidental?: string
  slur?: string
  clef?: string
  fifths?: number
  marks?: string[]
  point?: [number, number]
}
export type Bar = {
  number: number
  meter?: string
  start: number
  length: number
  repeatStart: boolean
  repeatEnd: number
}
export type Direction = {
  kind: 'dynamic' | 'wedge' | 'pedal' | 'hold'
  value: string
  at: number
  bar: number
  number: string
}
export type Score = {
  directions: Direction[]
  rests: Rest[]
  pages: { xml: string; image?: string; notes: Note[] }[]
  notes: Note[]
  bars: Bar[]
  meter: string
  tempo: number
  sourceTempo?: number
  duration: number
}

export function readXML(xml: string) {
  if (xml.length > 15_000_000 || /<!ENTITY/i.test(xml)) throw Error('Invalid XML')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.documentElement.localName !== 'score-partwise' || doc.querySelector('parsererror'))
    throw Error('Expected partwise MusicXML')
  return doc
}

export function parsePiece(piece: Piece): Score {
  const directions: Direction[] = []
  const rests: Rest[] = []
  const bars: Bar[] = []
  const notes: Note[] = []
  let duration = 0,
    tempo = 0,
    meter = ''
  let beats = 4,
    beatType = 4
  const clefs = new Map<number, string>()
  const fifths = new Map<number, number>()
  const pages = piece.pages.map((page, pageIndex) => {
    const doc = readXML(page.xml)
    const parts = Array.from(doc.querySelectorAll('score-partwise > part'))
    if (!parts.length) throw Error('No parts')
    const divisions = parts.map(() => 1)
    const byPart = parts.map((p) => Array.from(p.querySelectorAll('measure')))
    const count = Math.max(...byPart.map((ms) => ms.length))
    if (!tempo)
      tempo = Number(
        doc.querySelector('sound[tempo]')?.getAttribute('tempo') ||
          doc.querySelector('per-minute')?.textContent ||
          0,
      )
    let localId = 0
    const pageNotes: Note[] = []
    for (let i = 0; i < count; i++) {
      const bar: Bar = {
        number: bars.length + 1,
        start: duration,
        length: 0,
        repeatStart: false,
        repeatEnd: 0,
      }
      for (const [part, measures] of byPart.entries()) {
        const measure = measures[i]
        if (!measure) continue
        const time = measure.querySelector('time')
        if (time && part === 0) {
          beats = Number(time.querySelector('beats')?.textContent) || 4
          beatType = Number(time.querySelector('beat-type')?.textContent) || 4
        }
        if (part === 0) {
          bar.meter = beats + '/' + beatType
          if (!meter) meter = bar.meter
        }
        measure.setAttribute('number', String(bar.number))
        if (measure.querySelector('repeat[direction="forward"]')) bar.repeatStart = true
        const end = measure.querySelector('repeat[direction="backward"]')
        if (end) bar.repeatEnd = Math.min(8, Math.max(2, Number(end.getAttribute('times')) || 2))
        let cursor = 0,
          onset = 0
        for (const el of measure.children) {
          if (el.localName === 'attributes') {
            const value = el.querySelector('divisions')?.textContent
            if (value) divisions[part] = Number(value)
            for (const clef of el.querySelectorAll('clef')) {
              const staff = parts.length === 1 ? Number(clef.getAttribute('number') || 1) : part + 1
              const sign = clef.querySelector('sign')?.textContent
              const line = clef.querySelector('line')?.textContent
              if (sign && line) clefs.set(staff, sign + ' on line ' + line)
            }
            for (const key of el.querySelectorAll('key')) {
              const count = key.querySelector('fifths')?.textContent
              if (!count) continue
              const staff = parts.length === 1 ? Number(key.getAttribute('number')) : part + 1
              if (!staff) fifths.clear()
              fifths.set(staff, Number(count))
            }
            continue
          }
          if (el.localName === 'direction') {
            const offset = Number(el.querySelector('offset')?.textContent || 0) / divisions[part]
            const at = duration + Math.max(0, cursor + (Number.isFinite(offset) ? offset : 0))
            for (const sign of el.querySelectorAll('direction-type > *')) {
              const kind = sign.localName
              const number = sign.getAttribute('number') || '1'
              if (kind === 'dynamics' && sign.firstElementChild)
                directions.push({
                  kind: 'dynamic',
                  value: sign.firstElementChild.localName,
                  at,
                  bar: bar.number,
                  number,
                })
              if (kind === 'wedge' || kind === 'pedal')
                directions.push({
                  kind,
                  value: sign.getAttribute('type') || '',
                  at,
                  bar: bar.number,
                  number,
                })
            }
            continue
          }
          if (!['note', 'backup', 'forward'].includes(el.localName)) continue
          const length = Number(el.querySelector('duration')?.textContent || 0) / divisions[part]
          if (!Number.isFinite(length) || length < 0 || length > 512) throw Error('Bad score time')
          if (el.localName === 'backup') {
            cursor = Math.max(0, cursor - length)
            continue
          }
          if (el.localName === 'forward') {
            cursor += length
            bar.length = Math.max(cursor, bar.length)
            continue
          }
          if (!el.querySelector('chord')) {
            onset = cursor
            cursor += length
          }
          bar.length = Math.max(bar.length, cursor, onset + length)
          const marks = Array.from(
            el.querySelectorAll('notations > articulations > *, notations > fermata'),
            (m) => m.localName,
          )
          if (marks.includes('fermata'))
            directions.push({
              kind: 'hold',
              value: String(length),
              at: duration + onset + length,
              bar: bar.number,
              number: '1',
            })
          if (el.querySelector('grace') || !length) continue
          const staff =
            parts.length === 1 ? Number(el.querySelector('staff')?.textContent || 1) : part + 1
          const type = el.querySelector('type')?.textContent
          const dots = el.querySelectorAll('dot').length
          const actual = el.querySelector('actual-notes')?.textContent
          const normal = el.querySelector('normal-notes')?.textContent
          const rhythm: RhythmEvent = {
            bar: bar.number,
            start: duration + onset,
            length,
            staff,
            voice: el.querySelector('voice')?.textContent || '1',
            written: type
              ? 'dotted '.repeat(Math.min(3, dots)) +
                type +
                (actual && normal ? ' (' + actual + ' in the time of ' + normal + ')' : '')
              : undefined,
          }
          if (el.querySelector('rest')) {
            if (el.getAttribute('print-object') !== 'no') {
              // Verovio preserves these IDs for both rest and full-measure rest glyphs.
              const id = `op-rest-${pageIndex}-${rests.length}`
              el.setAttribute('id', id)
              rests.push({ ...rhythm, id })
            }
            continue
          }
          const pitch = el.querySelector('pitch')
          if (!pitch) continue
          const step = 'CDEFGAB'.indexOf(pitch.querySelector('step')?.textContent || '?')
          const alter = Number(pitch.querySelector('alter')?.textContent || 0)
          const octave = Number(pitch.querySelector('octave')?.textContent)
          const midi = 12 * (octave + 1) + [0, 2, 4, 5, 7, 9, 11][step] + alter
          if (
            !Number.isFinite(midi) ||
            midi < 0 ||
            midi > 127 ||
            step < 0 ||
            !Number.isInteger(octave)
          )
            throw Error('Invalid pitch')
          const id = `op-${pageIndex}-${++localId}`
          const slurs = Array.from(el.querySelectorAll('slur'), (s) => s.getAttribute('type'))
          el.setAttribute('id', id)
          const coord = Array.from(el.childNodes)
            .find((n) => n.nodeType === 8 && n.nodeValue?.includes('imgpos'))
            ?.nodeValue?.match(/imgpos:\s*(\d+),\s*(\d+)/)
          const note: Note = {
            ...rhythm,
            id,
            marks,
            midi,
            step,
            alter,
            octave,
            tuplet: !!actual || !!el.querySelector('notations tuplet'),
            finger:
              Number(el.querySelector('notations technical fingering')?.textContent) || undefined,
            accidental: el.querySelector('accidental')?.textContent || undefined,
            clef: clefs.get(staff),
            fifths: fifths.get(staff) ?? fifths.get(0),
            slur: slurs.join('+') || undefined,
            tieStart: !!el.querySelector('tie[type="start"],tied[type="start"]'),
            tieStop: !!el.querySelector('tie[type="stop"],tied[type="stop"]'),
            point: coord ? [Number(coord[1]), Number(coord[2])] : undefined,
          }
          pageNotes.push(note)
        }
      }
      if (!bar.length) bar.length = (beats * 4) / beatType
      bars.push(bar)
      duration += bar.length
    }
    notes.push(...pageNotes)
    return {
      xml: new XMLSerializer().serializeToString(doc.documentElement),
      notes: pageNotes,
      image: page.image,
    }
  })
  if (!notes.length || !Number.isFinite(duration) || duration <= 0) throw Error('No playable notes')
  notes.sort((a, b) => a.start - b.start || a.midi - b.midi)
  return {
    pages,
    rests,
    directions: directions.sort((a, b) => a.at - b.at),
    notes,
    bars,
    meter,
    duration,
    sourceTempo: tempo || undefined,
    tempo: Math.round(Math.min(240, Math.max(25, tempo || 90))),
  }
}

export type Span = { start: number; end: number }
export function bounds(selection: RhythmEvent[]): Span {
  return {
    start: Math.min(...selection.map((n) => n.start)),
    end: Math.max(...selection.map((n) => n.start + n.length)),
  }
}

export function selectionSpan(notes: Note[], rests: RhythmEvent[]): Span | null {
  return notes.length || rests.length ? bounds([...notes, ...rests]) : null
}

export type Attack = { note: Note; at: number; length: number; continuations?: Note[] }
export function attacks(notes: Note[], span: Span): Attack[] {
  const open = new Map<string, Attack>()
  const out: Attack[] = []
  for (const n of notes) {
    if (n.start + n.length <= span.start + 1e-7 || n.start >= span.end - 1e-7) continue
    const key = `${n.staff}.${n.voice}.${n.midi}`
    const from = Math.max(span.start, n.start)
    const to = Math.min(span.end, n.start + n.length)
    const prev = open.get(key)
    let a: Attack
    if (n.tieStop && prev && Math.abs(prev.at + prev.length - from) < 1e-6) {
      a = prev
      a.length = to - a.at
      a.continuations ??= []
      a.continuations.push(n)
    } else {
      a = { note: n, at: from, length: to - from }
      out.push(a)
    }
    if (n.tieStart) open.set(key, a)
    else open.delete(key)
  }
  return out
}

// A practice selection follows written order. Whole-score playback follows simple repeats.
export function passages(score: Score, start: number, range: Span | null): Span[] {
  if (range) return [{ start, end: range.end }]
  const path: Span[] = []
  let repeatFrom = 0,
    section = 0
  for (const bar of score.bars) {
    if (bar.repeatStart) repeatFrom = bar.start
    if (!bar.repeatEnd) continue
    const end = bar.start + bar.length
    if (end > start) {
      path.push({ start: Math.max(section, start), end })
      for (let i = 1; i < bar.repeatEnd; i++) path.push({ start: repeatFrom, end })
    }
    repeatFrom = section = end
  }
  if (section < score.duration) path.push({ start: Math.max(start, section), end: score.duration })
  return path
}
