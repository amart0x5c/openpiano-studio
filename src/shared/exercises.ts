import type { Exercise } from './studio'

export const playbackSpeeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]

export function sameExercise(a: Exercise, b: Exercise) {
  return (
    a.pieceId === b.pieceId &&
    a.first === b.first &&
    a.last === b.last &&
    a.staff === b.staff &&
    a.tempo === b.tempo &&
    (a.speed ?? 1) === (b.speed ?? 1) &&
    !!a.timed === !!b.timed &&
    a.ids?.length === b.ids?.length &&
    (!a.ids || a.ids.every((id, i) => id === b.ids?.[i]))
  )
}
