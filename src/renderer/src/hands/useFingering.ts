import { useEffect, useMemo, useState } from 'react'
import type { StaffChoice } from '../../../shared/studio'
import { filterFingers, suggestFingers, type Fingering } from '../music/fingering'
import type { Score } from '../music/score'

// Each score can be heard with or without the scanned hints. Reuse both plans.
const cache = new WeakMap<Score | Fingering, Promise<Fingering>>()

export function useFingering(
  score: Score,
  enabled: boolean,
  side: StaffChoice,
  printed?: Fingering,
) {
  const [attempt, retry] = useState(0)
  const [state, setState] = useState<{ score: Score; printed?: Fingering; result?: Fingering }>()
  useEffect(() => {
    if (!enabled) return
    let current = true
    const key = printed ?? score
    let task = cache.get(key)
    if (!task) {
      task = suggestFingers(score, printed)
      cache.set(key, task)
    }
    task.then(
      (result) => {
        if (current) setState({ score, printed, result })
      },
      () => {
        if (cache.get(key) === task) cache.delete(key)
        if (current) setState({ score, printed })
      },
    )
    return () => {
      current = false
    }
  }, [score, printed, enabled, attempt])
  const ready = state?.score === score && state.printed === printed
  const result = enabled && state?.score === score ? state.result : undefined
  const fingers = useMemo(() => result && filterFingers(result, side), [result, side])
  return {
    fingers,
    loading: enabled && !ready,
    failed: enabled && ready && !result,
    retry() {
      setState(undefined)
      retry((v) => v + 1)
    },
  }
}
