// @vitest-environment jsdom
import { test, expect } from 'vitest'
import { attacks, parsePiece } from '../src/renderer/src/music/score'
import { expression } from '../src/renderer/src/music/expression'
import { findings, applyReview } from '../src/renderer/src/music/review'
import { languages } from '../src/renderer/src/i18n'
import { context, cropBounds, tieGuide } from '../src/renderer/src/music/context'

const note = (marks = '', staff = 1) =>
  '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><staff>' +
  staff +
  '</staff><notations>' +
  marks +
  '</notations></note>'
const sign = (s: string) => '<direction><direction-type>' + s + '</direction-type></direction>'
const piece = (events: string) => ({
  title: 'Study',
  pages: [
    { xml: '<score-partwise><part><measure>' + events + '</measure></part></score-partwise>' },
  ],
})
const span = { start: 0, end: 4 }
test('accent and staccato combine without shortening the following beat', () => {
  const score = parsePiece(
    piece(note('<articulations><accent/><staccato/></articulations>') + note()),
  )
  const [a, b] = attacks(score.notes, span)
  const { sound } = expression(score)
  expect(sound(a, span).gain).toBeGreaterThan(sound(b, span).gain)
  expect(sound(a, span).until).toBeLessThan(1)
  expect(b.at).toBe(1)
})
test('two fermatas across staves delay playback once and keep the cursor on the held chord', () => {
  const score = parsePiece(
    piece(
      note('<fermata/>') +
        '<backup><duration>1</duration></backup>' +
        note('<fermata/>', 2) +
        note(),
    ),
  )
  const c = expression(score).clock(span)
  expect(c.elapsed(1)).toBe(1.5)
  expect(c.written(1.24)).toBeLessThan(1)
  expect(c.written(1.5)).toBe(1)
  expect(expression(score).clock({ start: 1, end: 2 }).elapsed(2)).toBe(1)
})
test('hairpin shapes attacks, pedal sustains notes until release or selection end', () => {
  const score = parsePiece(
    piece(
      sign('<dynamics><p/></dynamics>') +
        sign('<wedge type="crescendo"/>') +
        sign('<pedal type="start"/>') +
        note() +
        note() +
        sign('<wedge type="stop"/>') +
        sign('<pedal type="stop"/>') +
        sign('<dynamics><f/></dynamics>') +
        note(),
    ),
  )
  const [a, b, c] = attacks(score.notes, span)
  const { sound } = expression(score)
  expect(sound(a, span).until).toBe(2)
  expect(sound(a, { start: 0, end: 1.4 }).until).toBe(1.4)
  expect(sound(a, span).gain).toBeLessThan(sound(b, span).gain)
  expect(sound(b, span).gain).toBeLessThan(sound(c, span).gain)
})
test('a printed tempo requires an independent match for automatic, reversible application', () => {
  const source = piece('<direction><sound tempo="104"/></direction>' + note())
  const score = parsePiece(source)
  const suggestions = (bpm: number) =>
    findings(
      JSON.stringify({ findings: [{ bar: 1, sign: 'quarter=' + bpm }] }),
      0,
      score,
      languages.en,
    )
  const matched = suggestions(104)
  expect(matched[0]).toMatchObject({ tempo: 104, auto: true, decision: 'accepted' })
  expect(suggestions(140)[0].decision).toBeUndefined()
  expect(suggestions(500)).toEqual([])
  expect(applyReview(source, score, matched).pages[0].xml).toContain('<per-minute>104</per-minute>')
  expect(applyReview(source, score, [])).toBe(source)
  expect(source.pages[0].xml).not.toContain('metronome')
})
test('drop duplicates, existing marks, out-of-range bars and unsupported output', () => {
  const source = piece(note('<fermata/>'))
  const score = parsePiece(source)
  const reported = [
    { bar: 1, sign: 'mf' },
    { bar: 2, sign: 'f' },
    { bar: 1, sign: 'mf' },
    { bar: 1, sign: 'fermata' },
    { bar: 1, sign: '<invalid/>' },
  ]
  const items = findings(JSON.stringify({ findings: reported }), 0, score, languages.en)
  expect(items).toHaveLength(1)
  expect(applyReview(source, score, items)).toBe(source)
  items[0].decision = 'accepted'
  const changed = parsePiece(applyReview(source, score, items))
  expect(changed.directions.some((d) => d.value === 'mf')).toBe(true)
  expect(findings(JSON.stringify({ findings: reported }), 0, changed, languages.en)).toEqual([])
})
test('whole-piece and selection contexts describe actual notes without embedding the source', () => {
  const p = piece(note())
  const s = parsePiece({ title: p.title, pages: [...p.pages, ...p.pages] })
  const whole = JSON.parse(context(p.title, s, undefined, 'en'))
  expect(whole.summary).toHaveLength(2)
  expect(whole.summary[0].pitchRange).toEqual(['C4', 'C4'])
  for (const request of ['What happens in measure 2?', 'Покажи 2-й такт', 'Що у такті №2?']) {
    const focused = JSON.parse(context(p.title, s, undefined, 'en', request))
    expect(focused.requestedBar).toBe(2)
    expect(focused.detail[0].bar).toBe(2)
  }
  expect(JSON.parse(context(p.title, s, undefined, 'en', 'Bar 200?')).requestedBarExists).toBe(
    false,
  )
  const excerpt = JSON.parse(context(p.title, s, { notes: [s.notes[1]] }, 'en'))
  expect(excerpt.detail[0].bar).toBe(2)
  expect(excerpt.detail[0].pitch).toBe('C4')
  expect(excerpt.scope).toBe('selected passage')
  expect(excerpt.otherNotesByBarStaffPitch).toBeUndefined()
  expect(whole.glossary).toBeUndefined()
  const question = JSON.parse(context(p.title, s, undefined, 'en', 'How do I play F♮ after F♯?'))
  expect(question.glossary).toContainEqual(languages.en.notation.marks.natural)
  expect(question.glossary).toContainEqual(languages.en.notation.marks.sharp)
  expect(question.sign).toBeUndefined()
  const uk = JSON.parse(context(p.title, s, undefined, 'en', 'Що означає бекар?'))
  expect(uk.glossary).toEqual([languages.uk.notation.marks.natural])
  const clefs = JSON.parse(context(p.title, s, undefined, 'en', 'Які тут ключі?'))
  expect(clefs.glossary).toEqual([
    languages.uk.notation.marks.treble,
    languages.uk.notation.marks.bass,
  ])
})

test('chat gives beat positions, rests and printed marks without prescribing how to count', () => {
  const rest = '<note><rest/><duration>1</duration><type>eighth</type></note>'
  const score = parsePiece(
    piece(
      '<attributes><divisions>2</divisions><time><beats>3</beats><beat-type>4</beat-type></time></attributes>' +
        rest +
        note('<articulations><staccato/></articulations>') +
        '<note><pitch><step>B</step><alter>-1</alter><octave>3</octave></pitch><duration>3</duration><type>quarter</type><dot/><accidental>flat</accidental></note>' +
        note() +
        '<backup><duration>6</duration></backup>' +
        rest.replace('<rest/>', '<rest/><voice>2</voice>') +
        rest.replace('</note>', '<staff>2</staff></note>') +
        rest.replace('<note>', '<note print-object="no">'),
    ),
  )
  const data = JSON.parse(context('Study', score, { notes: score.notes }, 'en'))
  expect(data.relatedRests).toHaveLength(1)
  expect(data.relatedRests[0]).toMatchObject({
    startsAt: 'first half of beat 1',
    written: 'eighth rest',
    durationBeats: 0.5,
  })
  expect(data.pulse).toBeUndefined()
  expect(data.staccato).toBeUndefined()
  const localized = JSON.parse(context('Study', score, { notes: score.notes }, 'uk'))
  expect(localized.detail[0].marks).toEqual([languages.uk.notation.marks.staccato[0]])
  expect(localized.detail[0].pitch).not.toBe(data.detail[0].pitch)
  expect(localized.detail[1].printedAccidental).toBe(languages.uk.notation.marks.flat[0])
  expect(data.detail[0]).toMatchObject({
    startsAt: 'second half of beat 1',
    durationBeats: 0.5,
    written: 'eighth',
    marks: ['Staccato'],
  })
  expect(data.detail[1]).toMatchObject({
    startsAt: 'beat 2',
    written: 'dotted quarter',
    printedAccidental: languages.en.notation.marks.flat[0],
  })
  expect(data.selectionSize).toBe(3)
  expect(data.playing.keyPresses).toBe(3)
  const last = JSON.parse(context('Study', score, { notes: score.notes.slice(1) }, 'en'))
  expect(last.relatedRests).toBeUndefined()
  expect(last.staccato).toBeUndefined()
})

test('an offset alone is not a rest and an incomplete bar has no assumed count', () => {
  const s = parsePiece(piece('<forward><duration>1</duration></forward>' + note()))
  const data = JSON.parse(context('Study', s, { notes: s.notes }, 'uk'))
  expect(data.relatedRests).toBeUndefined()
  expect(data.detail[0].startsAt).toBeUndefined()
  expect(data.detail[0].offsetQuarters).toBe(1)
  expect(data.pulse).toBeUndefined()
})

test('chat explains the same written rhythm with and without a tie or a slur', () => {
  const make = (join: 'tie' | 'slur' | 'none') => {
    const n = (duration: number, type: string, end: string) =>
      '<note><pitch><step>E</step><octave>4</octave></pitch><duration>' +
      duration +
      '</duration><voice>1</voice><type>' +
      type +
      '</type><staff>1</staff>' +
      (join === 'none'
        ? ''
        : '<notations><' +
          (join === 'tie' ? 'tied' : 'slur') +
          ' type="' +
          end +
          '"/></notations>') +
      '</note>'
    return parsePiece(
      piece(
        '<attributes><divisions>2</divisions><key><fifths>-1</fifths></key><clef><sign>G</sign><line>2</line></clef></attributes>' +
          n(1, 'eighth', 'start') +
          n(4, 'half', 'stop'),
      ),
    )
  }
  for (const kind of ['tie', 'slur', 'none'] as const) {
    const s = make(kind)
    const c = JSON.parse(context('Test', s, { notes: s.notes }, 'en', '', 61))
    expect(c.practiceBpm).toBe(61)
    expect(c.scoreTempo).toBeUndefined()
    expect(c.firstNote).toMatchObject({ clef: 'G on line 2', keySignatureFifths: -1 })
    expect(c.playing.keyPresses).toBe(kind === 'tie' ? 1 : 2)
    expect(c.playing.tieChains).toBe(kind === 'tie' ? 1 : 0)
    if (kind === 'slur') expect(c.detail[0].slur).toBe('start')
    if (kind !== 'tie') continue
    expect(c.playing.ties[0]).toMatchObject({ fullHoldQuarters: 2.5, written: ['eighth', 'half'] })
    expect(c.playing.ties[0].endsAtBarline).toBe(true)
    expect(c.playing.ties[0].action).toBeUndefined()
    const tail = JSON.parse(context('Test', s, { notes: [s.notes[1]] }, 'en'))
    const localized = JSON.parse(context('Test', s, { notes: s.notes }, 'en', '', 70, languages.uk))
    expect(localized.playing.ties[0].written).toEqual(['восьма', 'половинна'])
    expect(localized.playing.ties[0].pitch).toBe('E4')
    const card = tieGuide(s, s.notes, 'en', languages.uk)
    expect(card?.action).toContain('2,5 чверті')
    expect(card?.action).toContain('E4')
    expect(tail.playing.keyPresses).toBe(0)
    expect(tail.playing.ties[0].continuesOutsideSelection).toBe(true)
    const sign = {
      id: 't',
      kind: 'tie',
      code: 'tie',
      title: 'Tie',
      bar: 1,
      description: 'Hold',
      ids: s.notes.map((n) => n.id),
    }
    expect(JSON.parse(context('Test', s, { notes: s.notes, sign }, 'en')).playing).toEqual(
      c.playing,
    )
  }
})

test('chords, ties between pages, meter changes and long selections keep their semantics', () => {
  const start = note('<tied type="start"/>')
  const end = note('<tied type="stop"/>')
  const chord = note().replace('<pitch>', '<chord/><pitch>').replace('>C<', '>G<')
  const pages = [
    piece(start + chord).pages[0],
    piece('<attributes><time><beats>6</beats><beat-type>8</beat-type></time></attributes>' + end)
      .pages[0],
  ]
  const s = parsePiece({ title: 'Test', pages })
  const c = JSON.parse(context('Test', s, { notes: s.notes }, 'en'))
  expect(c.playing).toMatchObject({
    keyPresses: 2,
    distinctStartTimes: 1,
    simultaneousPressGroups: [{ keys: [{ pitch: 'C4' }, { pitch: 'G4' }] }],
  })
  expect(c.playing.ties[0]).toMatchObject({ fromBar: 1, toBar: 2, fullHoldQuarters: 2 })
  expect(c.playing.tiedChord).toBeUndefined()
  expect(
    c.playing.simultaneousPressGroups[0].keys.map((k: { holdQuarters: number }) => k.holdQuarters),
  ).toEqual([2, 1])
  expect(JSON.parse(context('Test', s, { notes: [s.notes[2]] }, 'en')).meter).toBe('6/8')
  const long = parsePiece(piece(note().repeat(100)))
  const text = context('Test', long, { notes: long.notes }, 'uk')
  expect(text.length).toBeLessThan(7800)
  expect(JSON.parse(text)).toMatchObject({
    truncated: true,
    selectionSize: 100,
    playing: { keyPresses: 100 },
  })
})

test('a tied chord has one shared instruction, even when only the continuation is selected', () => {
  const chord = (type: string) => {
    const root = note('<tied type="' + type + '"/>')
    return root + root.replace('<pitch>', '<chord/><pitch>').replace('>C<', '>E<')
  }
  const score = parsePiece(piece(chord('start') + chord('stop')))
  const all = JSON.parse(context('Test', score, { notes: score.notes }, 'en')).playing
  expect(all.simultaneousPressGroups).toHaveLength(1)
  expect(all.tiedChord).toEqual({ pitches: ['C4', 'E4'], fullHoldQuarters: 2 })
  expect(tieGuide(score, score.notes, 'en', languages.en)?.action).toContain(
    'Press C4, E4 together once',
  )
  const last = JSON.parse(context('Test', score, { notes: score.notes.slice(2) }, 'en')).playing
  expect(last.tiedChord.action).toBeUndefined()
  expect(tieGuide(score, score.notes.slice(2), 'en', languages.en)?.action).toContain(
    'Keep holding C4, E4',
  )
  expect(last.keyPresses).toBe(0)
})

test('an original crop excludes surrounding notes and margins unless expanded', () => {
  const region = { page: 0, x: 0, y: 0.25, w: 0.5, h: 0.25 }
  expect(cropBounds(region)).toEqual({ x: 0, y: 0.25, w: 0.5, h: 0.25 })
  expect(cropBounds(region, true).x).toBe(0)
  expect(cropBounds(region, true).h).toBeCloseTo(0.33)
  const score = parsePiece(piece(note() + note('', 2)))
  const data = JSON.parse(context('Test', score, { region, notes: [score.notes[0]] }, 'en'))
  expect(data.detail).toHaveLength(1)
  expect(data.otherNotesByBarStaffPitch).toBeUndefined()
  expect(data.summary).toBeUndefined()
})
