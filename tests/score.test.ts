// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { test, expect } from 'vitest'
import { parsePiece, attacks, bounds, passages, readXML } from '../src/renderer/src/music/score'
import { canOpenExercise, exerciseSelection } from '../src/renderer/src/music/exercise'
import { label, languages } from '../src/renderer/src/i18n'
import positions from '../src/renderer/src/music/demo-points.json'

const xml = readFileSync('docs/research/reference.musicxml', 'utf8')
const demo = parsePiece({ title: 'Demo', pages: [{ xml }] })

test('the reference has 12 four-beat measures across both staves', () => {
  expect(demo.notes).toHaveLength(96)
  expect(demo.bars).toHaveLength(12)
  expect(demo.duration).toBe(48)
  expect(demo.notes.filter((n) => n.start === 0).map((n) => n.midi)).toEqual([48, 60])
  expect(positions).toHaveLength(demo.notes.length)
  expect(demo.notes.some((n) => n.voice === '2')).toBe(true)
  const chord = demo.notes.filter((n) => n.start === 16 && n.staff === 1)
  expect(chord.map((n) => n.midi)).toEqual([60, 64, 67])
  expect(bounds(chord)).toEqual({ start: 16, end: 18 })
})

test('two pages keep local symbols and use independent IDs on one timeline', () => {
  const score = parsePiece({ title: 'Pair', pages: [{ xml }, { xml }] })
  expect(score.duration).toBe(96)
  expect(score.pages[1].notes[0]).toMatchObject({ bar: 13, start: 48 })
  expect(new Set(score.notes.map((n) => n.id)).size).toBe(192)
  expect(readXML(score.pages[1].xml).querySelector('measure')?.getAttribute('number')).toBe('13')
})

test('a saved passage on page two keeps the leading rest and one note of a chord', () => {
  const page = {
    xml: `<score-partwise><part><measure>
    <attributes><divisions>2</divisions></attributes>
    <note><rest/><duration>1</duration></note>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>
    <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration></note>
    </measure></part></score-partwise>`,
  }
  const score = parsePiece({ title: 'Two pages', pages: [page, page] })
  const ids = [score.notes[3].id, score.rests[1].id]
  const bookmark = { pieceId: 'demo', first: 2, last: 2, staff: 1 as const, tempo: 80, ids }
  expect(canOpenExercise(score, bookmark)).toBe(true)
  expect(canOpenExercise(score, { ...bookmark, staff: 2 })).toBe(false)
  expect(canOpenExercise(score, { ...bookmark, ids: [...ids, 'op-9-99'] })).toBe(false)
  expect(canOpenExercise(score, { ...bookmark, last: 3 })).toBe(false)
  const { notes, signs } = exerciseSelection(score, ids, languages.en)
  expect(notes).toEqual([score.notes[3]])
  expect(signs[0].rest).toBe(score.rests[1])
  expect(bounds([...notes, signs[0].rest!])).toEqual({ start: 1, end: 2 })
})

test('language changes preserve written accidentals and do not transpose pitches', () => {
  const sharp = demo.notes.find((n) => n.alter === 1)!
  expect(label(sharp, 'en')).toBe('F♯')
  expect(label(sharp, 'uk')).toBe(languages.uk.noteList[3] + '♯')
  expect(
    label(
      demo.notes.find((n) => n.alter === -1)!,
      'uk',
    ),
  ).toBe(languages.uk.noteList[5] + '♭')
})

test('a tied pitch has one attack, with a new attack if the selection starts inside it', () => {
  const pitch = '<pitch><step>B</step><octave>4</octave></pitch><duration>1</duration>'
  const xml =
    '<score-partwise><part><measure><barline><repeat direction="forward"/></barline><note>' +
    pitch +
    '<tie type="start"/></note></measure><measure><note>' +
    pitch +
    '<tie type="stop"/></note><barline><repeat direction="backward"/></barline></measure></part></score-partwise>'
  const s = parsePiece({ title: 'Tie', pages: [{ xml }] })
  expect(attacks(s.notes, bounds(s.notes))).toMatchObject([{ at: 0, length: 2 }])
  expect(attacks(s.notes, { start: 1.5, end: 2 })).toMatchObject([{ at: 1.5, length: 0.5 }])
  expect(passages(s, 0, null)).toEqual([
    { start: 0, end: 2 },
    { start: 0, end: 2 },
  ])
  expect(passages(s, 1, { start: 1, end: 2 })).toEqual([{ start: 1, end: 2 }])
})
test('rejects empty, malformed and entity-bearing documents', () => {
  for (const input of [
    '<score-partwise/>',
    '<score-partwise>',
    '<!ENTITY foo "foo">' + xml,
    '<html/>',
  ]) {
    expect(() => parsePiece({ title: 'Invalid', pages: [{ xml: input }] })).toThrow()
  }
})
