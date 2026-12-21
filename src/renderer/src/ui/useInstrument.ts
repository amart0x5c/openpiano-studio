import { useCallback, useEffect, useRef, useState } from 'react'
import { liveNote } from '../music/sound'
import { keyOffset } from '../music/practice'
import type { Attack } from './Microphone'
import { useMidi } from './Midi'

export function useInstrument(enabled: boolean, computer: boolean, onPitch: Attack) {
  const { attacks } = useMidi()
  const [octave, setOctave] = useState(4)
  const [down, setDown] = useState<number[]>([])
  const voices = useRef(new Map<string, { pitch: number; stop: () => void }>()).current
  const latest = useRef(onPitch)
  latest.current = onPitch
  const release = useCallback(
    (id: string) => {
      const voice = voices.get(id)
      if (!voice) return
      voice.stop()
      voices.delete(id)
      setDown([...voices.values()].map((v) => v.pitch))
    },
    [voices],
  )
  const press = useCallback(
    (id: string, pitch: number) => {
      if (!enabled || voices.has(id)) return
      const releaseKey = latest.current(pitch)
      const silence = liveNote(pitch, 96)
      voices.set(id, {
        pitch,
        stop: () => {
          releaseKey?.()
          silence()
        },
      })
      setDown([...voices.values()].map((v) => v.pitch))
    },
    [voices, enabled],
  )
  const shift = useCallback(
    (step: number) => setOctave((o) => Math.max(0, Math.min(7, o + step))),
    [],
  )
  useEffect(() => {
    if (!enabled) return
    const input: Attack = (pitch, delay) => latest.current(pitch, delay)
    const reset = () => {
      for (const id of voices.keys()) release(id)
    }
    attacks.add(input)
    window.addEventListener('blur', reset)
    return () => {
      reset()
      attacks.delete(input)
      window.removeEventListener('blur', reset)
    }
  }, [attacks, enabled, voices, release])
  useEffect(() => {
    if (!enabled || !computer) return
    function start(e: KeyboardEvent) {
      if (
        e.repeat ||
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.defaultPrevented ||
        (e.target instanceof Element &&
          e.target.closest(
            'textarea,input:not([type=range]),select,[contenteditable],.assistant,dialog',
          ))
      )
        return
      if (e.code === 'KeyZ' || e.code === 'KeyX') {
        e.preventDefault()
        shift(e.code === 'KeyX' ? 1 : -1)
        return
      }
      const offset = keyOffset(e.code)
      if (offset < 0) return
      e.preventDefault()
      press(e.code, (octave + 1) * 12 + offset)
    }
    const end = (e: KeyboardEvent) => release(e.code)
    window.addEventListener('keydown', start)
    window.addEventListener('keyup', end)
    return () => {
      window.removeEventListener('keydown', start)
      window.removeEventListener('keyup', end)
    }
  }, [enabled, computer, octave, shift, press, release])
  useEffect(() => {
    if (!computer) for (const id of voices.keys()) if (id.startsWith('Key')) release(id)
  }, [computer, voices, release])
  return { down, press, release, octave, shift, base: computer ? (octave + 1) * 12 : undefined }
}
