import type { CSSProperties } from 'react'
import { ChevronUp, Metronome } from 'lucide-react'
import type { Preferences, Configure } from './Settings'
import type { Strings } from '../i18n'
import { useControlMenu } from './useControlMenu'

type Props = { t: Strings; prefs: Preferences; configure: Configure }

export function MetronomeControls({ t, prefs, configure }: Props) {
  const { open, setOpen, area, trigger } = useControlMenu()
  const volume = Math.round(prefs.metronomeVolume * 100)
  return (
    <div className="split-control metronome" ref={area}>
      <button
        title={t.click}
        aria-pressed={prefs.metronome}
        onClick={() => configure({ metronome: !prefs.metronome })}
      >
        <Metronome />
      </button>
      <button
        ref={trigger}
        title={t.clickSettings}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronUp />
      </button>
      {open && (
        <div className="control-menu metronome-menu" role="dialog" aria-label={t.clickSettings}>
          <label>
            <span>
              {t.clickVolume} <output>{volume}%</output>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              aria-label={t.clickVolume}
              value={volume}
              style={{ '--fill': volume + '%' } as CSSProperties}
              onChange={(e) => configure({ metronomeVolume: +e.target.value / 100 })}
            />
          </label>
          <label className="continuous-click">
            {t.continuousClick}
            <input
              type="checkbox"
              checked={prefs.continuousClick}
              onChange={(e) => configure({ continuousClick: e.target.checked })}
            />
          </label>
          <small>{t.clickHelp}</small>
        </div>
      )}
    </div>
  )
}
