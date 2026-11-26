// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { languages } from '../src/renderer/src/i18n'
import { context } from '../src/renderer/src/music/context'
import { makeCursor } from '../src/renderer/src/music/cursor'
import { parsePiece, selectionSpan, type Rest } from '../src/renderer/src/music/score'
import { fingerSign, selectionLabel, type Sign } from '../src/renderer/src/music/signs'

const xml = `<score-partwise><part><measure>
<attributes><divisions>2</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes>
<note><rest/><duration>1</duration><voice>2</voice><type>eighth</type><staff>2</staff></note>
<note><pitch><step>B</step><octave>2</octave></pitch><duration>1</duration><voice>2</voice><type>eighth</type><staff>2</staff></note>
<note><rest/><duration>2</duration><voice>2</voice><type>quarter</type><staff>2</staff></note>
<backup><duration>4</duration></backup>
<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration><voice>1</voice><type>half</type><staff>1</staff></note>
</measure></part></score-partwise>`
const score = parsePiece({ title: 'Test', pages: [{ xml }, { xml }] })
const note = score.notes[1]
const asSign = (rest: Rest): Sign => ({
  rest,
  id: rest.id,
  bar: rest.bar,
  kind: 'rest',
  code: 'rest',
  title: 'Rest',
  description: '',
  ids: [],
})
const rests = score.rests.slice(0, 2)

test('selected rests preserve page, voice, and silent boundaries without renumbering pitches', () => {
  expect(new Set(score.rests.map((r) => r.id)).size).toBe(4)
  for (const r of score.rests) expect(score.pages[r.bar - 1].xml).toContain('id="' + r.id + '"')
  expect(note.id).toBe('op-0-1')
  expect(selectionSpan([note], rests)).toEqual({ start: 0, end: 2 })
  expect(selectionSpan([], rests.slice(1))).toEqual({ start: 1, end: 2 })
  expect(selectionSpan([], [])).toBeNull()
  const cursor = makeCursor([note], rests)
  expect(cursor.starts.map((e) => e.at)).toEqual([0, 0.5, 1])
  expect(cursor.pause(1.8)).toEqual({ at: 1, notes: [] })
  expect(cursor.sounding(0.6)).toEqual([note])
  expect(cursor.sounding(1.5)).toEqual([])
  expect(makeCursor([], rests).step(0, 1)).toEqual({ at: 1, notes: [] })
})

test('explicit rests are separate from contextual ones and other voices', () => {
  const topic = { notes: [note], signs: rests.map(asSign) }
  const data = JSON.parse(context('Test', score, topic, 'en'))
  expect(data.relatedRests).toBeUndefined()
  expect(data.selectedTimeline).toMatchObject([
    { rest: 'Rest', staff: 2, voice: '2', startsAt: 'first half of beat 1', durationBeats: 0.5 },
    { pitch: 'B2', staff: 2, voice: '2', startsAt: 'second half of beat 1', durationBeats: 0.5 },
    { rest: 'Rest', staff: 2, voice: '2', startsAt: 'beat 2', durationBeats: 1 },
  ])
  expect(data.pulse).toMatchObject({ beatsPerBar: 2, selectedSpanBeats: 2, selectedSpanBars: 1 })
  const tail = JSON.parse(context('Test', score, { ...topic, signs: [asSign(rests[1])] }, 'en'))
  expect(tail.relatedRests).toHaveLength(1)
  expect(tail.selectedCounts.rests).toBe(1)
  expect(selectionLabel(topic.notes, topic.signs, languages.en).label).toBe('1 note · 2 rests')
})

test('a long selection retains counts and a sample of each selected category within budget', () => {
  const score = parsePiece({ title: 'Long', pages: Array.from({ length: 32 }, () => ({ xml })) })
  const marks = score.notes.map((n) => ({
    kind: 'artic',
    code: 'accent',
    title: 'Accent',
    id: n.id + '-accent',
    ids: [n.id],
    bar: n.bar,
    description: '',
  }))
  const value = context(
    'Test',
    score,
    { notes: score.notes, signs: [...score.rests.map(asSign), ...marks] },
    'en',
  )
  const data = JSON.parse(value)
  expect(value.length).toBeLessThanOrEqual(7500)
  expect(data.truncated).toBe(true)
  expect(data.selectedCounts).toEqual({ notes: 64, rests: 64, marks: 64 })
  expect(data.selectedMarks[0].relatedNotes[0].selected).toBe(true)
  expect(data.selectedTimeline[0].simultaneous).toContainEqual(
    expect.objectContaining({ rest: 'Rest' }),
  )
  expect(data.selectedTimeline).toContainEqual(expect.objectContaining({ pitch: 'B2' }))
})

test('finger guides identify all five fingers and keep the note naming language independent', () => {
  const names = ['thumb', 'index finger', 'middle finger', 'ring finger', 'little finger']
  for (const [index, name] of names.entries()) {
    const mark = fingerSign(note, index + 1, 'automatic', 'en', languages.en)
    expect(mark.title).toContain(name)
    expect(mark.description).toContain('B2')
    expect(mark.fingering?.hand).toBe('left')
    expect(mark.ids).toEqual([note.id])
  }
  const written = fingerSign(note, 3, 'musicxml', 'en', languages.uk)
  expect(written.description).toContain('B2')
  expect(written.description).toContain(languages.uk.fingering.usingFinger[2])
  expect(written.fingering?.hand).toBeUndefined()
  const tied = fingerSign({ ...note, tieStop: true }, 4, 'automatic', 'en', languages.en)
  expect(tied.description).toContain('without striking the key again')
})

test('chat distinguishes recognized numbers from generated suggestions, including marks-only selections', () => {
  const scan = fingerSign(note, 3, 'scan', 'en', languages.en)
  const automatic = fingerSign(note, 3, 'automatic', 'en', languages.en)
  expect(scan.id).not.toBe(automatic.id)
  const clicked = JSON.parse(context('Test', score, { sign: scan, notes: [note] }, 'en'))
  expect(clicked.sign.fingering).toEqual({ source: 'scan', number: 3 })
  expect(clicked.detail[0].pitch).toBe('B2')
  const framed = JSON.parse(context('Test', score, { signs: [automatic], notes: [] }, 'en'))
  expect(framed.detail).toEqual([])
  expect(framed.selectedMarks[0]).toMatchObject({
    fingering: { source: 'automatic', number: 3, hand: 'left' },
    relatedNotes: [{ pitch: 'B2', selected: false }],
  })
})
