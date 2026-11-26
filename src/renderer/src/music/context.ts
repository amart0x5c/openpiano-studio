import { attacks, selectionSpan, type Score, type Note, type RhythmEvent } from './score'
import { isRest, type Sign, type Topic, type Region } from './signs'
import { label, languages, type Lang, type Strings } from '../i18n'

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
  // A learner may ask about both clefs without knowing their names.
  const terms = /ключ/.test(words)
    ? languages.uk
    : /\bclefs?\b/.test(words)
      ? languages.en
      : undefined
  if (terms && !selected) {
    for (const code of ['treble', 'bass'] as const) entries.set(code, terms.notation.marks[code])
  }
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

const rounded = (value: number) => +value.toFixed(4)
function mentionedBar(question: string) {
  for (const { ai } of Object.values(languages)) {
    const match = ai.barReference.exec(question)
    if (match) return Number(match[1] || match[2])
  }
}

function pitchRange(notes: Note[], format: (n: Note) => string) {
  if (!notes.length) return
  let low = notes[0],
    high = notes[0]
  for (const note of notes) {
    if (note.midi < low.midi) low = note
    if (note.midi > high.midi) high = note
  }
  return [format(low), format(high)]
}

const writtenValues: Record<number, string> = {
  4: 'whole',
  3: 'dotted half',
  2: 'half',
  1.5: 'dotted quarter',
  1: 'quarter',
  0.75: 'dotted eighth',
  0.5: 'eighth',
  0.25: '16th',
  0.125: '32nd',
}
function written(event: RhythmEvent, t: Strings) {
  const type = event.written ?? writtenValues[event.length]
  const names = t.ai.writtenNames
  return Object.hasOwn(names, type) ? names[type as keyof typeof names] : type?.slice(0, 72)
}

function markName(code: string, t: Strings) {
  const marks = t.notation.marks
  return Object.hasOwn(marks, code) ? marks[code as keyof typeof marks][0] : code.slice(0, 32)
}

// Only assign beat positions when the bar is complete and the beat unit is clear.
// Preserve exact quarter offsets for pickups, compound meters and subdivisions.
function rhythm(score: Score, event: RhythmEvent, t: Strings) {
  const bar = score.bars[event.bar - 1]
  const offset = rounded(event.start - bar.start)
  const meter = bar.meter?.match(/^([234])\/4$/)
  const simple = meter && rounded(bar.length) === Number(meter[1])
  const beat = Math.floor(offset) + 1
  const start = Number.isInteger(offset)
    ? event.length === 0.5
      ? t.ai.firstHalf
      : t.ai.beat
    : Number.isInteger(offset * 2)
      ? t.ai.secondHalf
      : undefined
  return {
    bar: event.bar,
    staff: event.staff,
    voice: event.voice.slice(0, 16),
    written: written(event, t),
    ...(simple && start
      ? { startsAt: start.replace('{n}', String(beat)), durationBeats: rounded(event.length) }
      : { offsetQuarters: offset, quarters: rounded(event.length) }),
  }
}

function restContext(score: Score, notes: Note[], t: Strings, selected: Set<string>) {
  if (!notes.length) return
  const rests = []
  for (const rest of score.rests) {
    if (selected.has(rest.id)) continue
    const sameVoice = notes.filter(
      (n) => n.bar === rest.bar && n.staff === rest.staff && n.voice === rest.voice,
    )
    const first = sameVoice[0]
    if (!first) continue
    const preceding = rest.start < first.start
    if (preceding && rounded(rest.start + rest.length - first.start) !== 0) continue
    if (rest.start > sameVoice.at(-1)!.start) continue
    const timing = rhythm(score, rest, t)
    rests.push({
      ...timing,
      written: timing.written && t.ai.restName.replace('{value}', timing.written),
      position: preceding ? 'before first selected note in voice' : 'between selected notes',
    })
    if (rests.length === 8) break
  }
  return rests.length ? rests : undefined
}

function durationText(amount: number, t: Strings, units = t.ai.units) {
  const locale = t === languages.uk ? 'uk' : 'en'
  const plural = new Intl.PluralRules(locale).select(amount)
  const index = plural === 'one' ? 0 : plural === 'many' ? 2 : 1
  return amount.toLocaleString(locale, { maximumFractionDigits: 4 }) + ' ' + units[index]
}

// Match attacks across the entire piece before intersecting with the selection.
// A selection starting on a tie continuation must not invent a new key press.
function playingFacts(score: Score, notes: Note[], lang: Lang, t: Strings) {
  if (!notes.length) return
  const format = (n: Note) => label(n, lang) + n.octave
  const selected = new Set(notes.map((n) => n.id))
  type Key = { pitch: string; holdQuarters: number; staff: number }
  const starts = new Map<number, { bar: number; offsetQuarters: number; keys: Map<number, Key> }>()
  const ties = []
  let firstRhythm: string | undefined
  let sameRhythm = true
  let tiedCount = 0
  let keyPresses = 0
  for (const attack of attacks(score.notes, { start: 0, end: score.duration })) {
    const { note, continuations } = attack
    const beginsHere = selected.has(note.id)
    if (beginsHere) {
      const at = rounded(note.start)
      const group = starts.get(at) ?? {
        bar: note.bar,
        offsetQuarters: rounded(note.start - score.bars[note.bar - 1].start),
        keys: new Map<number, Key>(),
      }
      const previous = group.keys.get(note.midi)
      if (!previous) keyPresses++
      if (!previous || previous.holdQuarters < attack.length)
        group.keys.set(note.midi, {
          pitch: format(note),
          holdQuarters: rounded(attack.length),
          staff: note.staff,
        })
      starts.set(at, group)
    }
    if (!continuations || !(beginsHere || continuations.some((n) => selected.has(n.id)))) continue
    const chain = [note, ...continuations]
    // Only combine ties with identical timing and the same selected segments.
    const rhythm = chain
      .map((n) => [rounded(n.start), rounded(n.length), selected.has(n.id)].join('/'))
      .join(',')
    firstRhythm ??= rhythm
    if (firstRhythm !== rhythm) sameRhythm = false
    const selectedCount = chain.filter((n) => selected.has(n.id)).length
    tiedCount += selectedCount
    const last = score.bars[chain.at(-1)!.bar - 1]
    const toBarline = rounded(attack.at + attack.length - last.start - last.length) === 0
    ties.push({
      pitch: format(note),
      fromBar: note.bar,
      toBar: chain.at(-1)!.bar,
      written: chain.slice(0, 8).map((n) => written(n, t)?.slice(0, 48)),
      notesInChain: chain.length,
      selectedCount,
      fullHoldQuarters: rounded(attack.length),
      endsAtBarline: toBarline,
      continuesOutsideSelection: chain.some((n) => !selected.has(n.id)),
    })
  }
  const pitches = [...new Set(ties.map((tie) => tie.pitch))]
  const tiedChord =
    sameRhythm && tiedCount === notes.length && pitches.length > 1 && pitches.length <= 12
      ? { pitches, fullHoldQuarters: ties[0].fullHoldQuarters }
      : undefined
  const groups = [...starts.values()]
  return {
    keyPresses,
    tiedChord,
    simultaneousPressGroups: groups
      .filter((group) => group.keys.size > 1)
      .slice(0, 8)
      .map(({ bar, offsetQuarters, keys }) => ({
        bar,
        offsetQuarters,
        keys: [...keys.values()].slice(0, 12),
      })),
    distinctStartTimes: starts.size,
    tieChains: ties.length,
    ties: ties.slice(0, 6),
  }
}

// The localized card is independent of the facts sent to the model.
export function tieGuide(score: Score, notes: Note[], lang: Lang, t: Strings) {
  const facts = playingFacts(score, notes, lang, t)
  if (!facts) return
  const chord = facts.tiedChord
  const tie = facts.ties[0]
  if (!chord && !(facts.tieChains === 1 && tie.selectedCount === notes.length)) return
  const a = t.ai
  const action = chord
    ? (facts.keyPresses ? a.startChord : a.holdChord).replace('{pitches}', chord.pitches.join(', '))
    : (facts.keyPresses ? a.startTie : a.continueTie).replace('{pitch}', tie.pitch)
  return {
    fromBar: tie.fromBar,
    toBar: tie.toBar,
    action: action + ' ' + a.tieDuration + ' — ' + durationText(tie.fullHoldQuarters, t) + '.',
  }
}

export function context(
  title: string,
  score: Score,
  topic: Topic | undefined,
  lang: Lang,
  question = '',
  bpm = score.tempo,
  t: Strings = languages[lang],
) {
  const format = (n: Note) => label(n, lang) + n.octave
  const sign = topic?.sign
  const signs = topic?.signs ?? []
  // The learner can ask about a specific bar in whole-piece mode without
  // selecting it first. An explicit selection always has priority.
  const requested = topic ? undefined : mentionedBar(question)
  const notes = topic
    ? [...topic.notes].sort((a, b) => a.start - b.start || a.midi - b.midi)
    : requested !== undefined
      ? score.notes.filter((n) => n.bar === requested)
      : []
  const firstBar =
    sign?.bar ??
    (notes.length && signs.length
      ? Math.min(notes[0].bar, signs[0].bar)
      : (notes[0]?.bar ?? signs[0]?.bar ?? requested))
  const selectedRests = signs.filter(isRest)
  const selectedMarks = signs.filter((s) => !isRest(s))
  const restIds = new Set(selectedRests.map((s) => s.id))
  const byId = selectedMarks.length ? new Map(score.notes.map((n) => [n.id, n])) : undefined
  const chosen = new Set(notes.map((n) => n.id))
  function markDetails(s: Sign) {
    // Related pitches explain a marking, but do not expand the selection.
    const linked = s.ids.slice(0, 4).flatMap((id) => {
      const n = byId?.get(id)
      return n
        ? [
            {
              pitch: format(n),
              bar: n.bar,
              staff: n.staff,
              offsetQuarters: rounded(n.start - score.bars[n.bar - 1].start),
              selected: chosen.has(id),
            },
          ]
        : []
    })
    return {
      bar: s.bar,
      staff: s.staff,
      kind: s.kind,
      code: s.code,
      fingering: s.fingering,
      name: s.title.slice(0, 120),
      offsetQuarters: s.at !== undefined ? rounded(s.at - score.bars[s.bar - 1].start) : undefined,
      relatedNotes: linked.length ? linked : undefined,
      relatedNoteCount: s.ids.length || undefined,
    }
  }
  const first = notes[0]
  const sample = notes.slice(0, 24)
  const detail = sample.map((n) => ({
    pitch: format(n),
    ...rhythm(score, n, t),
    printedAccidental: n.accidental && markName(n.accidental, t),
    tie: n.tieStop ? (n.tieStart ? 'continue' : 'stop') : n.tieStart ? 'start' : undefined,
    slur: n.slur?.slice(0, 32),
    marks: n.marks?.length ? n.marks.slice(0, 6).map((mark) => markName(mark, t)) : undefined,
  }))
  // Chord tones share an onset. The span is elapsed time, not a sum of durations.
  const rests = selectedRests.flatMap((s) => (s.rest ? [s.rest] : []))
  const span = rests.length ? selectionSpan(notes, rests) : null
  const bar = firstBar && score.bars[firstBar - 1]
  const beatLabels = new Map<number, string>()
  function beats(n: number) {
    const length = rounded(n)
    const cached = beatLabels.get(length)
    if (cached) return cached
    const label = length === 0.5 ? t.ai.halfBeat : durationText(length, t, t.ai.beatUnits)
    beatLabels.set(length, label)
    return label
  }
  const pulse =
    span &&
    bar &&
    bar.meter === bar.length + '/4' &&
    [2, 3, 4].includes(bar.length) &&
    span.end <= bar.start + bar.length + 1e-7
      ? {
          beatsPerBar: bar.length,
          beatUnit: t.ai.writtenNames.quarter,
          selectedDuration: beats(span.end - span.start),
          selectedSpanBeats: rounded(span.end - span.start),
          selectedSpanBars: rounded((span.end - span.start) / bar.length),
          secondsPerBeat: rounded(60 / bpm),
        }
      : undefined
  const pauses = selectedRests.slice(0, 24).map((s) => ({
    rest: s.title,
    ...(s.rest ? rhythm(score, s.rest, t) : { bar: s.bar, staff: s.staff }),
  }))
  const nearby =
    firstBar && !topic?.region && !notes.length && !signs.length && !sign?.rest
      ? score.notes
          .filter((n) => Math.abs(n.bar - firstBar) <= 1 && !notes.includes(n))
          .slice(0, 16)
          .map((n) => [n.bar, n.staff, format(n)])
      : undefined
  const summary = topic
    ? undefined
    : score.pages.slice(0, 20).map((p, i) => ({
        page: i + 1,
        firstBar: p.notes[0]?.bar,
        lastBar: p.notes.at(-1)?.bar,
        pitchRange: pitchRange(p.notes, format),
        notes: p.notes.length,
        symbols: signature(score, i).slice(0, Math.min(800, Math.floor(2400 / score.pages.length))),
      }))
  const data = {
    title: title.slice(0, 140),
    scope: sign
      ? 'mark'
      : topic?.region
        ? 'original crop'
        : topic
          ? 'selected passage'
          : 'whole piece',
    source: score.pages.some((p) => p.image) ? 'score with page images' : 'MusicXML',
    imagePage: topic?.region && topic.region.page + 1,
    noteNames: lang === 'uk' ? 'Ukrainian fixed do' : 'English letter names',
    meter: firstBar ? (score.bars[firstBar - 1]?.meter ?? score.meter) : score.meter,
    scoreTempo: score.sourceTempo,
    practiceBpm: bpm,
    bars: score.bars.length,
    pages: score.pages.length,
    requestedBar: requested,
    requestedBarExists: requested === undefined ? undefined : !!score.bars[requested - 1],
    sign: sign && {
      bar: sign.bar,
      kind: sign.kind,
      name: sign.title.slice(0, 120),
      code: sign.code,
      fingering: sign.fingering,
      guide: sign.description.slice(0, 460),
      rhythm: sign.rest && rhythm(score, sign.rest, t),
    },
    glossary: glossary(question, sign?.code),
    selectionSize: notes.length + signs.length,
    selectedCounts: signs.length
      ? { notes: notes.length, rests: selectedRests.length, marks: selectedMarks.length }
      : undefined,
    pulse,
    selectedMarks: selectedMarks.length ? selectedMarks.slice(0, 24).map(markDetails) : undefined,
    relatedRests: restContext(score, sample, t, restIds),
    playing: playingFacts(score, notes, lang, t),
    firstNote: first && {
      clef: first.clef?.slice(0, 45),
      keySignatureFifths: first.fifths,
      dynamic: score.directions
        .findLast((d) => d.kind === 'dynamic' && d.at <= first.start)
        ?.value.slice(0, 24),
    },
    detail: selectedRests.length ? undefined : detail,
    otherNotesByBarStaffPitch: nearby,
    summary,
    truncated:
      selectedMarks.length > 24 ||
      selectedRests.length > 24 ||
      notes.length > detail.length ||
      (!topic && score.pages.length > 20),
  }
  // Keep valid JSON within the chat budget. Drop examples before selected facts.
  function serialize() {
    if (!selectedRests.length) return JSON.stringify(data)
    // Merge by written time, not SVG draw order. Keep simultaneous notes together.
    const times = new Map<number, object[]>()
    function add(start: number, event: object) {
      const at = rounded(start)
      const group = times.get(at) ?? []
      group.push(
        'durationBeats' in event && typeof event.durationBeats === 'number'
          ? { ...event, duration: beats(event.durationBeats) }
          : event,
      )
      times.set(at, group)
    }
    detail.forEach((event, i) => add(sample[i].start, event))
    pauses.forEach((event, i) =>
      add(
        selectedRests[i].rest?.start ?? selectedRests[i].at ?? score.bars[event.bar - 1].start,
        event,
      ),
    )
    const selectedTimeline = [...times]
      .sort(([a], [b]) => a - b)
      .map(([, events]) => (events.length === 1 ? events[0] : { simultaneous: events }))
    return JSON.stringify({ ...data, selectedTimeline })
  }
  let result = serialize()
  while (result.length > 7500) {
    data.truncated = true
    if (summary?.length) summary.pop()
    else if (nearby?.length) nearby.length = 0
    else if (data.relatedRests && data.relatedRests.length > 1) data.relatedRests.pop()
    else if (data.playing && data.playing.simultaneousPressGroups.length > 1)
      data.playing.simultaneousPressGroups.pop()
    else if (data.glossary?.length) data.glossary.pop()
    else if (data.playing?.ties.length) data.playing.ties.pop()
    else {
      // Keep a sample of every explicitly selected category, including rests.
      const largest = [detail, pauses, data.selectedMarks ?? []].sort(
        (a, b) => b.length - a.length,
      )[0]
      if (largest.length <= 1) break
      largest.pop()
    }
    result = serialize()
  }
  return result
}
export function cropBounds(r: Region, wider = false) {
  const mx = wider ? 0.035 : 0
  const my = wider ? 0.04 : 0
  const x = Math.max(0, r.x - mx)
  const y = Math.max(0, r.y - my)
  return { x, y, w: Math.min(1, r.x + r.w + mx) - x, h: Math.min(1, r.y + r.h + my) - y }
}
export async function excerpt(source: string, r?: Region, wider = false) {
  const img = new Image()
  img.src = source
  await img.decode()
  const canvas = document.createElement('canvas')
  const box = r ? cropBounds(r, wider) : { x: 0, y: 0, w: 1, h: 1 }
  const { x, y } = box
  const w = img.naturalWidth * box.w
  const h = img.naturalHeight * box.h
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
  return excerpt(
    source,
    {
      page: 0,
      x: Math.max(0, x / unit - 0.13),
      y: Math.max(0, (y - unit * 0.085) / img.naturalHeight),
      w: 0.22,
      h: (unit * 0.09) / img.naturalHeight,
    },
    true,
  )
}
