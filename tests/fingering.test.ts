// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { fingerInputs, filterFingers } from '../src/renderer/src/music/fingering'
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
