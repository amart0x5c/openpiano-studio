import { useEffect, useMemo, useState } from 'react'
import type { PrintedFingering } from '../../../shared/studio'
import type { Score } from '../music/score'
import { matchPrinted } from '../music/printed'

export function usePrinted(score: Score, id: string) {
  const eligible = useMemo(
    () => id !== 'demo' && score.pages.some((p) => p.image && p.notes.some((n) => n.point)),
    [score, id],
  )
  const written = useMemo(
    () =>
      !eligible &&
      score.notes.some(
        (n) => Number.isInteger(n.finger) && (n.finger ?? 0) >= 1 && (n.finger ?? 0) <= 5,
      ),
    [score, eligible],
  )
  const [data, setData] = useState<PrintedFingering>()
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [attempt, retry] = useState(0)

  useEffect(() => {
    if (!eligible) return
    let live = true
    setFailed(false)
    void window.studio.printedFingering(id).then(
      (value) => {
        if (live) setData(value)
      },
      () => {
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [eligible, id, attempt])

  const matches = useMemo(() => data && matchPrinted(score, data.pages), [score, data?.pages])
  const available = !!matches?.size
  const active = available && !!data?.enabled
  async function change(enabled: boolean) {
    if (!available || saving || !data) return
    setSaving(true)
    setFailed(false)
    try {
      await window.studio.printedFingering(id, enabled)
      setData({ ...data, enabled })
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  return {
    matches: active ? matches : undefined,
    active,
    available,
    saving,
    failed,
    scanning: eligible && !data && !failed,
    written,
    change,
    retry: () => retry((v) => v + 1),
  }
}
