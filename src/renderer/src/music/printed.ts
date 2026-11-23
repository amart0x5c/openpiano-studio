import type { PrintedDigit } from '../../../shared/studio'
import type { Note, Score } from './score'
import type { Fingering } from './fingering'

// An OCR confidence is about the character, not which key it belongs to.
// Accept only a unique onset on this page and the outward side of its staff.
export function matchPrinted(score: Score, scans: PrintedDigit[][]): Fingering {
  const matched = new Map<Note, number>()
  for (const [index, page] of score.pages.entries()) {
    const digits = scans[index]
    if (!page.image || !digits?.length) continue
    const groups = new Map<string, Note[]>()
    for (const note of page.notes) {
      const key = note.staff + ':' + Math.round(note.start * 1e6)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(note)
    }
    // Do not force a guess while an earlier voice still occupies a finger.
    const overlapping = new Set<Note[]>()
    const ends = new Map<number, number>()
    const ordered = [...groups.values()].sort((a, b) => a[0].start - b[0].start)
    for (const group of ordered) {
      const { staff, start } = group[0]
      const until = ends.get(staff) ?? 0
      if (until > start + 1e-6) overlapping.add(group)
      ends.set(
        staff,
        group.reduce((end, n) => Math.max(end, n.start + n.length), until),
      )
    }
    const columns = new Map<Note[], PrintedDigit[]>()
    for (const digit of digits) {
      const [x, y, , top, space] = digit
      const staff = y < top ? 1 : 2
      const side = staff === 1 ? 1 : -1
      let target: Note[] | undefined
      for (const group of groups.values()) {
        if (group[0].staff !== staff) continue
        if (
          !group.some(({ point }) => {
            if (!point) return false
            const [nx, ny] = point
            const distance = ((ny - y) * side) / space
            return (
              Math.abs(nx - x) <= 0.85 * space &&
              distance > 0.55 &&
              distance < 11 &&
              ny >= top - 4 * space &&
              ny <= top + 8 * space
            )
          })
        )
          continue
        if (target) {
          target = undefined
          break
        }
        target = group
      }
      if (!target || overlapping.has(target)) continue
      if (!columns.has(target)) columns.set(target, [])
      columns.get(target)!.push(digit)
    }
    for (const [chord, numbers] of columns) {
      // Never guess missing members of a stack, a tuplet count, or a change
      // of finger on a tied continuation. Written MusicXML takes precedence.
      if (
        numbers.length !== chord.length ||
        chord.some(
          (n) => !n.point || n.tuplet || n.tieStop || n.finger || n.midi < 21 || n.midi > 108,
        )
      )
        continue
      numbers.sort((a, b) => a[1] - b[1])
      chord.sort((a, b) => b.midi - a.midi)
      const side = chord[0].staff === 1 ? 1 : -1
      if (
        numbers.some(
          ([x, y, f, top, space], i) =>
            i > 0 &&
            (numbers[0][3] !== top ||
              Math.abs(x - numbers[0][0]) > 0.75 * space ||
              y - numbers[i - 1][1] < 0.65 * space ||
              (numbers[i - 1][2] - f) * side <= 0 ||
              chord[i - 1].midi === chord[i].midi),
        )
      )
        continue
      chord.forEach((n, i) => matched.set(n, numbers[i][2]))
    }
  }
  return matched
}
