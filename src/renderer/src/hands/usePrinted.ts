import { useEffect, useMemo, useState } from 'react'
import type { PrintedAction, PrintedFingering } from '../../../shared/studio'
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
  const [saveError, setSaveError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [attempt, retry] = useState(0)

  useEffect(() => {
    if (!eligible && !written) return
    let live = true
    setFailed(false)
    void window.studio.printedFingering(id, attempt ? 'scan' : undefined).then(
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
  }, [eligible, written, id, attempt])

  const pages = data?.pages
  const matches = useMemo(
    () => (pages && eligible ? matchPrinted(score, pages) : undefined),
    [score, pages, eligible],
  )
  const available = !!matches?.size
  const active = available && !!data?.enabled
  async function change(action: Exclude<PrintedAction, 'scan'>) {
    if (saving || !data) return
    setSaving(true)
    setSaveError(false)
    try {
      await window.studio.printedFingering(id, action)
      // Preserve page identity so a display change cannot invalidate the cached hand plan.
      setData({ ...data, ...action })
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }
  return {
    matches: available ? matches : undefined,
    visible: data?.visible ?? true,
    skipped: pages === null,
    saveError,
    active,
    available,
    saving,
    failed,
    scanning: (eligible || written) && !data && !failed,
    written,
    change,
    retry: () => {
      setData(undefined)
      setFailed(false)
      retry((v) => v + 1)
    },
  }
}
