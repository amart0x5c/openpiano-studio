import type { Exercise } from '../../../shared/studio'
import type { Strings } from '../i18n'
import type { Score } from './score'
import type { Sign } from './signs'

// Keep only the musical events. SVG positions and translated descriptions
// change with the layout and language, so they do not belong in the journal.
export function exerciseSelection(score: Score, ids: string[], t: Strings) {
  const wanted = new Set(ids)
  const notes = score.notes.filter((n) => wanted.has(n.id))
  const [title, description] = t.guide.rest
  const signs: Sign[] = score.rests
    .filter((r) => wanted.has(r.id))
    .map((rest) => ({
      id: rest.id,
      kind: 'rest',
      code: 'rest',
      title,
      description,
      rest,
      ids: [],
      bar: rest.bar,
      staff: rest.staff,
      at: rest.start,
    }))
  return { notes, signs }
}

export function canOpenExercise(score: Score, item: Exercise) {
  const { first, last, staff, ids } = item
  if (!score.bars[first - 1] || !score.bars[last - 1] || first > last) return false
  const selected = ids && new Set(ids)
  if (selected) {
    const available = new Set([...score.notes, ...score.rests].map((n) => n.id))
    if (!ids.every((id) => available.has(id))) return false
  }
  const start = score.bars[first - 1].start
  return score.notes.some(
    (n) =>
      (!selected || selected.has(n.id)) &&
      (!staff || n.staff === staff) &&
      n.start + n.length > start &&
      n.bar <= last,
  )
}
