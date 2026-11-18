import { useEffect, useRef, type RefObject } from 'react'
import type { View } from './ScoreView'

type Offset = { x: number; y: number }
export type Viewport = { score?: Offset; source?: Offset }
export type LastSession = {
  id: string
  zoom: number
  rollZoom?: number
  view: View
  beat: number
  viewport: Viewport
}

export function lastSession(): LastSession | undefined {
  if (!localStorage.ready || localStorage.reopenLast === 'false') return
  try {
    const data = JSON.parse(localStorage.getItem('lastSession') ?? 'null')
    if (
      !data ||
      !data.viewport ||
      typeof data.viewport !== 'object' ||
      typeof data.id !== 'string' ||
      !['score', 'both', 'source', 'falling'].includes(data.view) ||
      !Number.isInteger(data.zoom) ||
      data.zoom < 60 ||
      data.zoom > 220 ||
      data.zoom % 10 ||
      (data.rollZoom !== undefined &&
        (!Number.isInteger(data.rollZoom) ||
          data.rollZoom < 60 ||
          data.rollZoom > 220 ||
          data.rollZoom % 10)) ||
      !Number.isFinite(data.beat) ||
      data.beat < 0
    )
      return
    for (const key of ['score', 'source']) {
      const pos = data.viewport[key]
      if (pos && ![pos.x, pos.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return
    }
    return data
  } catch {
    return
  }
}

// The audio clock and scroll offsets change much faster than the profile needs to.
export function useSession(
  enabled: boolean,
  id: string,
  view: View,
  zoom: number,
  rollZoom: number,
  beat: RefObject<number>,
  initial?: LastSession,
) {
  const viewport = useRef<Viewport>(initial?.viewport ?? {}).current
  useEffect(() => {
    if (!enabled) {
      localStorage.removeItem('lastSession')
      return
    }
    let previous = ''
    function save() {
      const snapshot = JSON.stringify({ id, view, zoom, rollZoom, beat: beat.current, viewport })
      if (snapshot !== previous) localStorage.setItem('lastSession', snapshot)
      previous = snapshot
    }
    save()
    const timer = window.setInterval(save, 2000)
    window.addEventListener('pagehide', save)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pagehide', save)
    }
  }, [enabled, id, view, zoom, rollZoom, beat, viewport])
  return viewport
}
