import { useMidi } from './Midi'
import type { useInstrument } from './useInstrument'
import type { Note } from '../music/score'
import type { Layout } from '../music/keyboard'
import { pianoLetters } from '../music/practice'
import { languages, type Lang } from '../i18n'

type Props = {
  hands?: React.ReactNode
  active: Note[]
  guideKey?: number
  lang: Lang
  layout: Layout
  instrument: ReturnType<typeof useInstrument>
  letters: boolean
  matched?: number[]
  wrong?: number
}
export function Keyboard({
  hands,
  active,
  guideKey,
  lang,
  layout,
  instrument,
  letters,
  matched,
  wrong,
}: Props) {
  const { held, sustained } = useMidi().frame
  const { down, press, release, base } = instrument
  const sounding = new Map(active.map((n) => [n.midi, n.staff]))
  return (
    <div className={'key-bed' + (hands ? ' with-hands' : '')}>
      <div className="keys">
        {layout.map(({ pitch: key, black, index, x, w }) => {
          const hand = sounding.get(key)
          const letter = letters && base !== undefined && pianoLetters[key - base]
          const pressed = down.includes(key)
          return (
            <button
              key={key}
              data-midi={key}
              className={[
                'key',
                black ? 'black' : 'white',
                hand ? 'active hand' + hand : '',
                guideKey === key ? 'related' : '',
                pressed ? 'pressed' : '',
                held.has(key) ? 'midi-held' : sustained.has(key) ? 'midi-sustained' : '',
                matched?.includes(key) ? 'matched' : '',
                wrong === key ? 'wrong' : '',
              ].join(' ')}
              aria-label={'MIDI ' + key}
              style={{ left: x * 100 + '%', width: w * 100 + '%' }}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.currentTarget.setPointerCapture(e.pointerId)
                press('pointer' + e.pointerId, key)
              }}
              onLostPointerCapture={(e) => release('pointer' + e.pointerId)}
              onPointerUp={(e) => release('pointer' + e.pointerId)}
              onPointerCancel={(e) => release('pointer' + e.pointerId)}
              onClick={(e) => {
                if (e.detail === 0) {
                  press('keyboard', key)
                  release('keyboard')
                }
              }}
            >
              {letter ? (
                <kbd>{letter}</kbd>
              ) : hand || pressed || held.has(key) || sustained.has(key) ? (
                <i />
              ) : null}
              {!black && (key % 12 === 0 || hand || held.has(key)) && (
                <span>
                  {languages[lang].noteList[index]}
                  {key % 12 === 0 && <sub>{key / 12 - 1}</sub>}
                </span>
              )}
            </button>
          )
        })}
        {hands}
      </div>
    </div>
  )
}
