import type { Score, Note } from './score'
import type { Topic, Region } from './signs'
import { label, languages, type Lang } from '../i18n'

export function signature(score: Score, page: number) {
  const doc = new DOMParser().parseFromString(score.pages[page].xml, 'application/xml')
  const tags =
    'clef,metronome,wedge,pedal,dynamics,repeat,fermata,articulations,accidental,slur,tied'
  const measures = Array.from(doc.querySelectorAll('part > measure'))
    .map((m) => {
      const symbols = Array.from(m.querySelectorAll(tags)).map((el) => {
        const value =
          el.getAttribute('type') ||
          el.getAttribute('direction') ||
          el.textContent?.trim().replace(/\s+/g, '') ||
          Array.from(el.children)
            .map((c) => c.localName)
            .join('+')
        return el.localName + '=' + value
      })
      return symbols.length
        ? m.getAttribute('number') + ': ' + [...new Set(symbols)].join(', ')
        : ''
    })
    .filter(Boolean)
  return measures.join('; ')
}
// A question can name a marking without selecting it. Keep definitions separate
// from observations about the score, even if the learner switches languages.
function glossary(question: string, selected?: string) {
  const words = question.toLowerCase()
  const entries = new Map<string, string[]>()
  for (const t of Object.values(languages)) {
    for (const [code, entry] of Object.entries(t.notation.marks)) {
      if (code === selected) continue
      const [name, symbol] = entry[0].split(' · ')
      const named = words.includes(name.toLowerCase())
      const bySymbol = symbol && /[♮♭♯]/.test(symbol) && words.includes(symbol)
      if (named || (bySymbol && !entries.has(code))) entries.set(code, entry)
    }
  }
  return entries.size ? [...entries.values()].slice(0, 3) : undefined
}

export function context(
  title: string,
  score: Score,
  topic: Topic | undefined,
  lang: Lang,
  question = '',
) {
  const format = (n: Note) => label(n, lang) + n.octave
  const pages = score.pages.map((p, i) => [i + 1, p.notes[0]?.bar, p.notes.at(-1)?.bar])
  const notes = topic?.notes ?? []
  const at = topic?.sign?.bar ?? notes[0]?.bar
  const detail = notes
    .slice(0, 72)
    .map((n) => [
      n.bar,
      n.staff,
      n.voice,
      +(n.start - score.bars[n.bar - 1].start).toFixed(3),
      format(n),
      n.length,
      n.marks?.join('+'),
    ])
  const nearby = at
    ? score.notes
        .filter((n) => Math.abs(n.bar - at) <= 1)
        .slice(0, 70)
        .map((n) => n.bar + '@' + n.staff + ' ' + format(n))
        .join(', ')
    : ''
  const summary = score.pages.map((p, i) => {
    const pitches = p.notes.map((n) => n.midi)
    const [, , last] = pages[i]
    return {
      page: i + 1,
      lastBar: last,
      notes: p.notes.length,
      midiRange: pitches.length ? [Math.min(...pitches), Math.max(...pitches)] : [],
      symbols: signature(score, i).slice(0, Math.max(100, Math.floor(2600 / pages.length))),
    }
  })
  const sign = topic?.sign
  return JSON.stringify({
    title: title.slice(0, 140),
    scope: sign
      ? 'mark'
      : topic?.region
        ? 'original crop'
        : topic
          ? 'selected passage'
          : 'whole piece',
    noteNames: lang === 'uk' ? 'Ukrainian fixed do' : 'English letter names',
    meter: score.meter,
    initialBpm: score.tempo,
    bars: score.bars.length,
    sign: sign && { bar: sign.bar, name: sign.title, guide: sign.description },
    glossary: glossary(question, sign?.code),
    imagePage: topic?.region && topic.region.page + 1,
    selectionSize: notes.length,
    columns: 'bar, staff, voice, quarter offset, note, duration in quarters, articulation',
    detail,
    nearby,
    summary,
    examples: topic ? undefined : score.notes.slice(0, 24).map((n) => [n.bar, format(n), n.length]),
  })
}
export async function excerpt(source: string, r?: Region) {
  const img = new Image()
  img.src = source
  await img.decode()
  const canvas = document.createElement('canvas')
  const x = r ? Math.max(0, r.x - 0.035) : 0,
    y = r ? Math.max(0, r.y - 0.04) : 0
  const w = img.naturalWidth * ((r ? Math.min(1, r.x + r.w + 0.035) : 1) - x)
  const h = img.naturalHeight * ((r ? Math.min(1, r.y + r.h + 0.04) : 1) - y)
  const scale = Math.min(1, 1750 / Math.max(w, h))
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const g = canvas.getContext('2d')!
  g.fillStyle = 'white'
  g.fillRect(0, 0, canvas.width, canvas.height)
  g.drawImage(
    img,
    img.naturalWidth * x,
    img.naturalHeight * y,
    w,
    h,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  return canvas.toDataURL('image/jpeg', 0.92)
}

// The opening tempo is tiny on a whole-page thumbnail. Centre a second
// reading on the first staff using source coordinates supplied by homr.
export async function opening(source: string, notes: Note[]) {
  const first = notes.find((n) => n.staff === 1 && n.point)
  if (!first?.point) return
  const img = new Image()
  img.src = source
  await img.decode()
  const [x, y] = first.point
  if (x > img.naturalWidth || y > img.naturalHeight) return
  const unit = img.naturalWidth
  return excerpt(source, {
    page: 0,
    x: Math.max(0, x / unit - 0.13),
    y: Math.max(0, (y - unit * 0.085) / img.naturalHeight),
    w: 0.22,
    h: (unit * 0.09) / img.naturalHeight,
  })
}
