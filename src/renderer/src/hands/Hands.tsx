import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Layout } from '../music/keyboard'
import type { Note } from '../music/score'
import type { Fingering } from '../music/fingering'
import { poseAt, prepare } from './motion'
import type { scene } from './scene'

type Props = {
  notes: Note[]
  fingers: Fingering
  time: number
  layout: Layout
  numbers: boolean
  transparency: number
  unavailable: string
}

export function Hands({ notes, fingers, time, layout, numbers, transparency, unavailable }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const frames = useMemo(() => prepare(notes, fingers), [notes, fingers])
  const view = useRef<ReturnType<typeof scene>>(undefined)
  const paint = useRef(() => {})
  useLayoutEffect(() => {
    paint.current = () => {
      try {
        view.current?.draw(
          layout,
          frames.map((hand) => poseAt(hand, time)),
          numbers,
        )
      } catch {
        setFailed(true)
      }
    }
    paint.current()
  }, [layout, frames, time, numbers])

  useLayoutEffect(() => {
    if (failed) return
    const el = canvas.current!
    let disposed = false
    function lost() {
      if (!disposed) setFailed(true)
    }
    const observer = new ResizeObserver(() => paint.current())
    el.addEventListener('webglcontextlost', lost)
    void import('./scene.js')
      .then(({ scene }) => {
        if (disposed) return
        view.current = scene(
          el,
          Array.from(el.parentElement!.querySelectorAll<HTMLElement>('.finger-badge')),
        )
        observer.observe(el)
        paint.current()
      })
      .catch(lost)
    return () => {
      disposed = true
      observer.disconnect()
      el.removeEventListener('webglcontextlost', lost)
      view.current?.dispose()
      view.current = undefined
    }
  }, [failed])

  if (failed)
    return (
      <span role="alert" className="hand-unavailable">
        {unavailable}
      </span>
    )
  return (
    <>
      <canvas
        ref={canvas}
        className="hand-stage"
        aria-hidden="true"
        style={{ opacity: 1 - transparency / 100 }}
      />
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} hidden aria-hidden="true" className={'finger-badge hand' + (i < 5 ? 1 : 2)}>
          {(i % 5) + 1}
        </span>
      ))}
    </>
  )
}
