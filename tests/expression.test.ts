// @vitest-environment jsdom
import { test, expect } from 'vitest'
import { attacks, parsePiece } from '../src/renderer/src/music/score'
import { expression } from '../src/renderer/src/music/expression'
import { findings, applyReview } from '../src/renderer/src/music/review'
import { languages } from '../src/renderer/src/i18n'
import { context } from '../src/renderer/src/music/context'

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
  const excerpt = JSON.parse(context(p.title, s, { notes: [s.notes[1]] }, 'en'))
  expect(excerpt.detail[0][0]).toBe(2)
  expect(excerpt.detail[0][4]).toBe('C4')
  expect(excerpt.scope).toBe('selected passage')
  expect(whole.glossary).toBeUndefined()
  const question = JSON.parse(context(p.title, s, undefined, 'en', 'How do I play F♮ after F♯?'))
  expect(question.glossary).toContainEqual(languages.en.notation.marks.natural)
  expect(question.glossary).toContainEqual(languages.en.notation.marks.sharp)
  expect(question.sign).toBeUndefined()
  const uk = JSON.parse(context(p.title, s, undefined, 'en', 'Що означає бекар?'))
  expect(uk.glossary).toEqual([languages.uk.notation.marks.natural])
})
