// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { languages } from '../src/renderer/src/i18n'
import { context } from '../src/renderer/src/music/context'
import { makeCursor } from '../src/renderer/src/music/cursor'
import { parsePiece, selectionSpan, type Rest } from '../src/renderer/src/music/score'
import { selectionLabel, type Sign } from '../src/renderer/src/music/signs'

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
