import { useEffect, useMemo, useState } from 'react'
import type { StaffChoice } from '../../../shared/studio'
import { filterFingers, suggestFingers, type Fingering } from '../music/fingering'
import type { Score } from '../music/score'

const cache = new WeakMap<Score, Promise<Fingering>>()

export function useFingering(score: Score, enabled: boolean, side: StaffChoice) {
  const [attempt, retry] = useState(0)
  const [state, setState] = useState<{ score: Score; result?: Fingering }>()
  useEffect(() => {
    if (!enabled) return
    let current = true
    let task = cache.get(score)
    if (!task) {
      task = suggestFingers(score)
      cache.set(score, task)
    }
    task.then(
      (result) => {
        if (current) setState({ score, result })
      },
      () => {
        if (cache.get(score) === task) cache.delete(score)
        if (current) setState({ score })
      },
    )
    return () => {
      current = false
    }
  }, [score, enabled, attempt])
  const result = enabled && state?.score === score ? state.result : undefined
  const fingers = useMemo(() => result && filterFingers(result, side), [result, side])
  return {
    fingers,
    loading: enabled && state?.score !== score,
    failed: enabled && state?.score === score && !result,
    retry() {
      setState(undefined)
      retry((v) => v + 1)
    },
  }
}
