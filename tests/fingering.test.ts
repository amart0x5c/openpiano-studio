// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { fingerInputs, filterFingers } from '../src/renderer/src/music/fingering'
import type { PrintedDigit } from '../src/shared/studio'
import { matchPrinted } from '../src/renderer/src/music/printed'
import type { Note } from '../src/renderer/src/music/score'
import { parsePiece } from '../src/renderer/src/music/score'
import { prepare, poseAt, x } from '../src/renderer/src/hands/motion'

// Original two-staff exercise. A held note is shared with a second voice.
const xml = `<score-partwise><part id="P1">
<measure number="1">
<attributes><divisions>2</divisions><staves>2</staves></attributes>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration>
<tie type="start"/><voice>1</voice><staff>1</staff>
<notations><technical><fingering>2</fingering></technical></notations></note>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration>
<tie type="stop"/><voice>1</voice><staff>1</staff></note>
<backup><duration>4</duration></backup>
<note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration>
<voice>2</voice><staff>1</staff></note>
<note><pitch><step>F</step><alter>1</alter><octave>4</octave></pitch>
<duration>3</duration><voice>2</voice><staff>1</staff></note>
<backup><duration>4</duration></backup>
<note><pitch><step>B</step><octave>2</octave></pitch><duration>4</duration>
<voice>3</voice><staff>2</staff></note>
</measure></part></score-partwise>`
const score = parsePiece({ title: 'Held keys', pages: [{ xml }] })
score.tempo = 120

test('unisons and ties share the longest press and retain the written fingering', () => {
  const { keys, members } = fingerInputs(score)
  expect(keys).toEqual([
    [47, 2, 0, 1000, 0],
    [62, 1, 0, 1000, 2],
    [66, 1, 250, 750, 0],
  ])
  expect(members[1]).toHaveLength(3)
  expect(members.flat()).toHaveLength(score.notes.length)
})

test('hands follow staff choice and the score clock, including a held key under another voice', () => {
  const fingers = new Map(score.notes.map((n) => [n, n.midi === 47 ? 5 : n.midi === 62 ? 2 : 4]))
  const [right, left] = prepare(score.notes, fingers)
  expect(poseAt(right, 0)!.points[1].active).toBe(true)
  expect(poseAt(right, 0.35)!.points[1].x).toBeCloseTo(x(62))
  expect(poseAt(right, 0.5)!.points[3].z).toBeLessThan(0)
  expect(poseAt(right, 1.8)!.points.filter((p) => p.active)).toHaveLength(2)
  expect(poseAt(left, 1.8)!.points[4].x).toBeCloseTo(x(47))
  expect(poseAt(right, 2)!.points.some((p) => p.active)).toBe(false)
  expect(poseAt(prepare(score.notes, filterFingers(fingers, 2))[0], 0)).toBeNull()
  expect(prepare(score.notes, filterFingers(fingers, 1))[1]).toEqual([])
})

function head(midi: number, x: number, staff = 1, start = 0): Note {
  return {
    ...score.notes[0],
    midi,
    staff,
    start,
    length: 1,
    point: [x, staff === 1 ? 120 : 230],
    finger: undefined,
    tieStart: false,
    tieStop: false,
  }
}
function sheet(...pages: Note[][]) {
  return {
    ...score,
    notes: pages.flat(),
    pages: pages.map((notes) => ({ notes, xml, image: 'image' })),
  }
}

test('scanned numbers are page-specific constraints, kept separate from written fingering', () => {
  const a = head(60, 100),
    b = head(62, 100, 1, 1),
    c = head(67, 100, 2, 1)
  const piece = sheet([a], [b, c])
  const detected = matchPrinted(piece, [[[100, 85, 3, 100, 10]], [[100, 260, 2, 200, 10]]])
  expect([...detected.keys()]).toEqual([a, c])
  expect(fingerInputs(piece, detected).keys.map((k) => k[4])).toEqual([3, 0, 2])
  expect(fingerInputs(piece).keys.map((k) => k[4])).toEqual([0, 0, 0])
  b.finger = 4
  expect(fingerInputs(piece, new Map([[b, 2]])).keys[1][4]).toBe(4)
})

test('complete ordered chords are accepted on either hand, ambiguous stacks are skipped', () => {
  const upper = [head(60, 100), head(67, 100)]
  const lower = [head(45, 100, 2), head(53, 100, 2)]
  const s = sheet([...upper, ...lower])
  const result = matchPrinted(s, [
    [
      [100, 87, 1, 100, 10],
      [100, 71, 5, 100, 10],
      [100, 257, 2, 200, 10],
      [100, 273, 5, 200, 10],
    ],
  ])
  expect(s.notes.map((n) => result.get(n))).toEqual([1, 5, 5, 2])
  for (const f of [0, 1, 2]) {
    const digits: PrintedDigit[] = [[100, 87, 2, 100, 10]]
    if (f) digits.push([100, 71, f, 100, 10])
    expect(matchPrinted(s, [digits]).size).toBe(0)
  }
})
test('ignore unrelated text, tuplets, continuations and candidates between adjacent notes', () => {
  const s = sheet([
    head(60, 104),
    head(62, 96, 1, 0.5),
    { ...head(64, 160, 1, 1), tuplet: true },
    { ...head(65, 210, 1, 2), tieStop: true },
  ])
  expect(
    matchPrinted(s, [
      [
        [100, 80, 3, 100, 10],
        [160, 88, 3, 100, 10],
        [210, 86, 2, 100, 10],
        [17, 82, 1, 100, 10],
      ],
    ]).size,
  ).toBe(0)
})

test('skip a new printed hint that could reuse a held finger in another voice', () => {
  const s = sheet([{ ...head(60, 100), length: 3 }, head(64, 160, 1, 1)])
  const matches = matchPrinted(s, [
    [
      [100, 80, 2, 100, 10],
      [160, 88, 2, 100, 10],
    ],
  ])
  expect([...matches.keys()]).toEqual([s.notes[0]])
})
