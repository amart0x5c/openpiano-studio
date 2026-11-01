import { readXML, type Score } from './score'
import type { Strings } from '../i18n'
import type { Piece } from '../../../shared/studio'

export type Finding = {
  page: number
  bar: number
  sign: string
  detail: string
  tempo?: number
  dynamic?: string
  decision?: 'accepted' | 'dismissed'
  auto?: boolean
}
export type ReviewData = { complete: boolean; items: Finding[] }

// Require an independently encoded playback tempo before applying any model
// observation automatically. Never infer pitch edits from a vision reply.
const dynamics = ['pp', 'p', 'mp', 'mf', 'f', 'ff']
export function findings(text: string, page: number, score: Score, t: Strings): Finding[] {
  const source = score.pages[page]
  const doc = readXML(source.xml)
  const raw = JSON.parse(text)
  if (!Array.isArray(raw.findings)) throw Error('Invalid review')
  const items: Finding[] = []
  for (const item of raw.findings.slice(0, 10)) {
    if (!item || typeof item.sign !== 'string') continue
    const bar = Number(item.bar)
    if (!Number.isInteger(bar) || !source.notes.some((n) => n.bar === bar)) continue
    const sign = item.sign.trim()
    const m = doc.querySelector('part > measure[number="' + bar + '"]')
    if (!m) continue
    const f: Finding = { page, bar, sign, detail: t.ai.compare }
    const tempo = /^quarter\s*=\s*(\d{2,3})$/i.exec(f.sign.trim())
    if (
      tempo &&
      bar === 1 &&
      page === 0 &&
      !doc.querySelector('metronome') &&
      Number(tempo[1]) >= 25 &&
      Number(tempo[1]) <= 240 &&
      !items.some((i) => i.tempo)
    ) {
      f.tempo = Number(tempo[1])
      const sound = doc.querySelector('part > measure:first-of-type sound[tempo]')
      if (sound && Number(sound.getAttribute('tempo')) === f.tempo) {
        f.decision = 'accepted'
        f.auto = true
      }
    } else if (dynamics.includes(sign)) {
      if (m.querySelector('dynamics') || items.some((i) => i.bar === bar && i.dynamic)) continue
      f.dynamic = sign
    } else {
      const tags: Record<string, string> = {
        fermata: 'fermata',
        accent: 'accent',
        staccato: 'staccato',
        pedal: 'pedal',
        crescendo: 'wedge',
        diminuendo: 'wedge',
        repeat: 'repeat',
        treble: 'clef',
        bass: 'clef',
      }
      if (!Object.hasOwn(tags, sign) || m.querySelector(tags[sign])) continue
      if (tags[sign] === 'clef') {
        const current = Array.from(doc.querySelectorAll('clef sign')).some(
          (e) => e.textContent === (sign === 'treble' ? 'G' : 'F'),
        )
        if (current || bar === source.notes[0].bar) continue
      }
      const key =
        sign === 'crescendo'
          ? 'cres'
          : sign === 'diminuendo'
            ? 'dim'
            : sign === 'repeat'
              ? 'endRepeat'
              : sign
      f.sign = t.notation.marks[key as keyof typeof t.notation.marks]?.[0] ?? t.guide.pedal[0]
    }
    if (!items.some((i) => i.sign === f.sign && i.bar === bar)) items.push(f)
  }
  return items
}

export function applyTempo(piece: Piece, tempo: number): Piece {
  if (!Number.isInteger(tempo) || tempo < 25 || tempo > 240) return piece
  const [first, ...rest] = piece.pages
  const doc = readXML(first.xml)
  const m = doc.querySelector('part > measure')
  if (!m || doc.querySelector('metronome')) return piece
  const dir = doc.createElement('direction')
  dir.setAttribute('placement', 'above')
  const type = dir.appendChild(doc.createElement('direction-type'))
  const met = type.appendChild(doc.createElement('metronome'))
  met.appendChild(doc.createElement('beat-unit')).textContent = 'quarter'
  met.appendChild(doc.createElement('per-minute')).textContent = String(tempo)
  const sound = m.querySelector('sound[tempo]') || dir.appendChild(doc.createElement('sound'))
  sound.setAttribute('tempo', String(tempo))
  m.insertBefore(dir, m.querySelector('note'))
  return {
    ...piece,
    pages: [{ ...first, xml: new XMLSerializer().serializeToString(doc) }, ...rest],
  }
}

export function applyReview(piece: Piece, score: Score, items: Finding[]) {
  const changes = items.filter((f) => f.decision === 'accepted')
  const tempo = changes.find((f) => f.tempo)?.tempo
  const base = tempo ? applyTempo(piece, tempo) : piece
  if (!changes.some((f) => f.dynamic)) return base
  return {
    ...base,
    pages: base.pages.map((p, page) => {
      const matches = changes.filter(
        (f) => f.page === page && f.dynamic && dynamics.includes(f.dynamic),
      )
      if (!matches.length) return p
      const doc = readXML(p.xml)
      const bars = doc.querySelectorAll('part:first-of-type > measure')
      const first = Number(
        readXML(score.pages[page].xml).querySelector('measure')?.getAttribute('number'),
      )
      for (const f of matches) {
        const m = bars[f.bar - first]
        if (!m || m.querySelector('dynamics')) continue
        const dir = doc.createElement('direction')
        dir.setAttribute('placement', 'below')
        dir
          .appendChild(doc.createElement('direction-type'))
          .appendChild(doc.createElement('dynamics'))
          .appendChild(doc.createElement(f.dynamic!))
        m.insertBefore(dir, m.querySelector('note'))
      }
      return { ...p, xml: new XMLSerializer().serializeToString(doc) }
    }),
  }
}
