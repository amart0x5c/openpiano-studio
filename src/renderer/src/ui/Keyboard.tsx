import { useMidi } from './Midi'
import { preview } from '../music/sound'
import type { Note } from '../music/score'
import { languages, type Lang } from '../i18n'
import { useState } from 'react'

export function Keyboard({
  active,
  lang,
  low,
  high,
}: {
  active: Note[]
  lang: Lang
  low: number
  high: number
}) {
  const [down, setDown] = useState<number>()
  const midi = useMidi()
  const { held, sustained } = midi.frame
  const start = midi.active
    ? Math.min(21, Math.floor(low / 12) * 12)
    : Math.min(36, Math.floor(low / 12) * 12)
  const finish = Math.max(midi.active ? 108 : 96, Math.ceil(high / 12) * 12)
  let whites = 0
  for (let i = start; i <= finish; i++) if (![1, 3, 6, 8, 10].includes(i % 12)) whites++
  const keys = []
  let white = 0
  const sounding = new Map(active.map((n) => [n.midi, n.staff]))
  for (let key = start; key <= finish; key++) {
    const note = key % 12
    const black = [1, 3, 6, 8, 10].includes(note)
    const index = [0, 2, 4, 5, 7, 9, 11].indexOf(note)
    const name = languages[lang].noteList[index]
    const hand = sounding.get(key)
    keys.push(
      <button
        key={key}
        data-midi={key}
        className={[
          'key',
          black ? 'black' : 'white',
          hand ? 'active hand' + hand : '',
          down === key ? 'pressed' : '',
          held.has(key) ? 'midi-held' : sustained.has(key) ? 'midi-sustained' : '',
        ].join(' ')}
        aria-label={'MIDI ' + key}
        style={{
          left: ((white - (black ? 0.315 : 0)) * 100) / whites + '%',
          width: ((black ? 0.63 : 1) * 100) / whites + '%',
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          setDown(key)
          preview([key])
        }}
        onPointerUp={() => setDown(undefined)}
        onPointerCancel={() => setDown(undefined)}
        onClick={(e) => {
          if (e.detail === 0) preview([key])
        }}
      >
        {!!hand || key === down || held.has(key) || sustained.has(key) ? <i /> : null}
        {!black && (note === 0 || hand || held.has(key)) && (
          <span>
            {name}
            {note === 0 && <sub>{key / 12 - 1}</sub>}
          </span>
        )}
      </button>,
    )
    if (!black) white++
  }
  return (
    <div className="key-bed">
      <div className="keys">{keys}</div>
    </div>
  )
}
