import type { Note, Rest, Score } from './score'
import { label, type Lang, type Strings } from '../i18n'

type FingerSource = 'automatic' | 'scan' | 'musicxml'

export type Sign = {
  kind: string
  code: string
  title: string
  description: string
  bar: number
  fingering?: { number: number; source: FingerSource; hand?: 'left' | 'right' }
  rest?: Rest
  at?: number
  staff?: number
  ids: string[]
  id: string
}
export type Region = { page: number; x: number; y: number; w: number; h: number }
export type Topic = { sign?: Sign; signs?: Sign[]; region?: Region; notes: Note[] }

export function fingerSign(
  note: Note,
  number: number,
  source: FingerSource,
  lang: Lang,
  t: Strings,
): Sign {
  const text = t.fingering
  // The automatic plan assigns a hand by staff. A printed digit alone
  // doesn't establish which hand the editor intended.
  const hand = source === 'automatic' ? (note.staff === 1 ? 'right' : 'left') : undefined
  const action = (note.tieStop ? text.holdWith : text.playWith)
    .replace('{pitch}', label(note, lang) + note.octave)
    .replace('{finger}', text.usingFinger[number - 1])
    .replace('{hand}', hand ? text[hand] : '')
  return {
    kind: 'fingering',
    code: 'finger' + number,
    id: `finger-${source}-${note.id}-${number}`,
    ids: [note.id],
    at: note.start,
    staff: note.staff,
    bar: note.bar,
    title: text.label + ' · ' + number + ' — ' + text.fingerNames[number - 1],
    description: action + ' ' + text.numbering,
    fingering: { number, source, hand },
  }
}

export function isRest(s: Sign) {
  return s.kind === 'rest' || s.kind === 'mRest'
}

export function selectionLabel(notes: Note[], signs: Sign[], t: Strings) {
  const rules = new Intl.PluralRules(t.locale)
  function count(n: number, names: string[]) {
    const form = rules.select(n)
    return n ? n + ' ' + names[form === 'one' ? 0 : form === 'few' ? 1 : 2] : ''
  }
  const rests = signs.filter(isRest).length
  const label = [
    count(notes.length, t.counts.notes),
    count(rests, t.counts.rests),
    count(signs.length - rests, t.counts.signs),
  ]
    .filter(Boolean)
    .join(' · ')
  const first = Math.min(notes[0]?.bar ?? Infinity, signs[0]?.bar ?? Infinity)
  const last = Math.max(notes.at(-1)?.bar ?? 0, signs.at(-1)?.bar ?? 0)
  return { label, bars: last ? t.bar + ' ' + first + (first < last ? ' – ' + last : '') : '' }
}

const glyphs: Record<string, string> = {
  E050: 'treble',
  E062: 'bass',
  E05C: 'alto',
  E260: 'flat',
  E261: 'natural',
  E262: 'sharp',
  E4A0: 'accent',
  E4A1: 'accent',
  E4A2: 'staccato',
  E4A3: 'staccato',
  E4A4: 'tenuto',
  E4A5: 'tenuto',
  E4A6: 'veryShort',
  E4A7: 'veryShort',
  E4AC: 'marcato',
  E4AD: 'marcato',
  E650: 'pedDown',
  E655: 'pedUp',
}
const dyn = ['ppp', 'pp', 'p', 'mp', 'mf', 'f', 'ff', 'fff']
const italian = [
  'pianississimo',
  'pianissimo',
  'piano',
  'mezzo piano',
  'mezzo forte',
  'forte',
  'fortissimo',
  'fortississimo',
]
const kinds =
  'clef meterSig keySig accid rest mRest tie slur tempo dynam hairpin pedal barLine artic fermata dots tupletNum ending trill arpeg fing'.split(
    ' ',
  )
const idOf = (e: Element | null) => e?.getAttribute('xml:id') || ''

// Verovio shares IDs between the engraving and its MEI. Follow the semantic
// endpoints even when notes move during layout or cross a system boundary.
export function readSigns(mei: string) {
  const map = new Map<string, Element>()
  const doc = new DOMParser().parseFromString(mei, 'application/xml')
  for (const el of doc.getElementsByTagName('*')) if (idOf(el)) map.set(idOf(el), el)
  return map
}
export function describeMarks(
  el: HTMLElement,
  score: Score,
  mei: Map<string, Element>,
  t: Strings,
  lang: Lang,
) {
  const notes = new Map(score.notes.map((n) => [n.id, n]))
  const restById = new Map(score.rests.map((r) => [r.id, r]))
  const elements = el.querySelectorAll(kinds.map((k) => 'g.' + k).join(',') + ', g.beam > polygon')
  const result: { item: Element; sign: Sign }[] = []
  const ref = (id: string) => {
    const note = notes.get(id)
    if (note) return [note]
    return Array.from(mei.get(id)?.querySelectorAll('note') ?? [])
      .map((n) => notes.get(idOf(n)))
      .filter((n): n is Note => !!n)
  }
  for (const item of elements) {
    const kind =
      item.localName === 'polygon' ? 'beam' : kinds.find((k) => item.classList.contains(k))!
    const entryId = item.id || item.parentElement?.id || ''
    const meta = mei.get(entryId)
    const rest = restById.get(entryId)
    const attr = (key: string) => meta?.getAttribute(key) || ''
    const uses = Array.from(item.querySelectorAll('use'), (u) =>
      (u.getAttribute('href') || u.getAttribute('xlink:href') || '').slice(1, 5).toUpperCase(),
    )
    const glyph = uses[0]
    const measure = item.closest('.measure') ?? item.closest('.system')?.querySelector('.measure')
    const bar =
      rest?.bar ||
      Number(mei.get(measure?.id || '')?.getAttribute('n')) ||
      notes.get(measure?.querySelector('.note')?.id || '')?.bar ||
      1
    const b = score.bars[bar - 1]
    if (!b) continue
    const parent = item.closest('.note,.chord')
    const first = ref(
      attr('startid').slice(1) || parent?.id || item.querySelector('.note')?.id || '',
    )
    if (kind === 'fing') {
      const digit = meta?.textContent?.trim() ?? ''
      if (first.length === 1 && /^[1-5]$/.test(digit)) {
        result.push({ item, sign: fingerSign(first[0], Number(digit), 'musicxml', lang, t) })
      }
      continue
    }
    const last = ref(attr('endid').slice(1))
    let at = rest?.start ?? first[0]?.start
    let related = first
    let code = glyphs[glyph] ?? kind
    if (kind === 'clef' && /^E05[0-5]$/.test(glyph)) code = 'treble'
    if (kind === 'clef' && /^E06[2-6]$/.test(glyph)) code = 'bass'
    if (kind === 'accid' && item.closest('.keySig')) continue
    if (kind === 'tupletNum') code = 'tuplet'
    if (kind === 'hairpin') code = attr('form') === 'dim' ? 'dim' : 'cres'
    if (kind === 'pedal' && attr('dir')) code = attr('dir') === 'up' ? 'pedUp' : 'pedDown'
    if (kind === 'barLine') {
      if (uses.includes('E044')) {
        const forward = mei.get(measure?.id || '')?.getAttribute('left') === 'rptstart'
        const start = forward
          ? bar
          : (score.bars.slice(0, bar).findLast((m) => m.repeatStart)?.number ?? 1)
        const end = forward
          ? (score.bars.find((m) => m.number >= start && m.repeatEnd)?.number ?? bar)
          : bar
        code = forward && !b.repeatEnd ? 'startRepeat' : 'endRepeat'
        related = score.notes.filter((n) => n.bar >= start && n.bar <= end)
      } else code = 'bar'
    }
    if (kind === 'tie' || kind === 'slur') {
      const a = first[0],
        z = last[0]
      related =
        kind === 'slur' && a && z
          ? score.notes.filter(
              (n) =>
                n.staff === a.staff &&
                n.voice === a.voice &&
                n.start >= a.start &&
                n.start <= z.start,
            )
          : first.concat(last)
    }
    if (kind === 'hairpin' || kind === 'dynam' || kind === 'pedal') {
      const type = kind === 'hairpin' ? 'wedge' : kind === 'dynam' ? 'dynamic' : 'pedal'
      const d = score.directions.find(
        (d) =>
          d.bar === bar &&
          d.kind === type &&
          d.value !== 'stop' &&
          (type !== 'dynamic' || d.value === meta?.textContent?.trim()),
      )
      if (d) {
        at = d.at
        const to =
          score.directions.find((v) => v.kind === type && v.at > d.at && v.number === d.number)
            ?.at ?? score.duration
        if (kind === 'dynam') {
          const at = score.notes.find((n) => n.start >= d.at)?.start
          related = score.notes.filter((n) => n.start === at)
        } else related = score.notes.filter((n) => n.start >= d.at && n.start < to)
      }
    }
    if (kind === 'fermata' && first.length)
      related = score.notes.filter((n) => n.start === first[0].start && n.staff === first[0].staff)
    if (kind === 'beam') related = ref(entryId)
    if (kind === 'artic' && parent?.classList.contains('chord')) related = ref(parent.id)
    const { marks, combo, dy, rests } = t.notation
    const entry = marks[code as keyof typeof marks] || t.guide[kind as keyof typeof t.guide]
    if (!entry) continue
    let [title, description] = entry
    if (
      kind === 'artic' &&
      related.some((n) => n.marks?.includes('accent') && n.marks?.includes('staccato'))
    )
      description += ' ' + combo
    if (kind === 'dynam') {
      const value = meta?.textContent?.trim() || item.textContent?.trim() || ''
      const i = dyn.indexOf(value)
      if (i >= 0) {
        code = value
        title = value + ' · ' + t.notation.dynamicNames[i]
        description =
          (t.notation.dynamicNames[i] === italian[i] ? '' : italian[i] + '. ') +
          t.signs.dynamic +
          ' ' +
          dy[i] +
          '. ' +
          t.signs.change
      } else if (value) title = value + ' · ' + title
    }
    if (kind === 'meterSig') {
      const digits = uses.filter((g) => /^E08[0-9]$/.test(g)).map((g) => g[3])
      if (digits.length >= 2) title += ' · ' + digits.slice(0, -1).join('') + '/' + digits.at(-1)
    }
    if (kind === 'rest')
      title = rests[['1', '2', '4', '8', '16', '32'].indexOf(attr('dur'))] ?? title
    if (kind === 'tempo' && meta?.textContent?.trim())
      title += ' · ' + meta.textContent.trim().slice(0, 60)
    if (kind === 'tupletNum' && uses.length)
      title +=
        ' · ' +
        uses
          .map((g) => parseInt(g, 16) - 0xe880)
          .filter((n) => n >= 0 && n <= 9)
          .join('')
    const staff =
      rest?.staff ??
      first[0]?.staff ??
      (Number(mei.get(item.closest('.staff')?.id || '')?.getAttribute('n')) || undefined)
    result.push({
      item,
      sign: {
        kind,
        id: entryId,
        bar,
        code,
        title,
        description,
        rest,
        staff,
        at,
        ids: related.map((n) => n.id),
      },
    })
  }
  return result
}
