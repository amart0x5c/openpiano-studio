import { useControlMenu } from './useControlMenu'
import { useMemo, useState } from 'react'
import {
  BookmarkPlus,
  SlidersHorizontal,
  RotateCcw,
  Keyboard,
  Check,
  X,
  CircleDashed,
} from 'lucide-react'
import type { StaffChoice } from '../../../shared/studio'
import { languages, label, type Strings, type Lang } from '../i18n'
import type { usePractice } from './usePractice'
import type { useInstrument } from './useInstrument'

export const defaults = {
  timed: false,
  hints: true,
  backing: true,
  accelerate: false,
  countIn: true,
}
type Options = typeof defaults
type Props = {
  t: Strings
  bars: number
  first: number
  last: number
  staff: StaffChoice
  settings: Options
  change: (o: Partial<Options>) => void
  range: (first: number, last: number, staff?: StaffChoice) => void
  loop: boolean
  saved: boolean
  save?: () => Promise<boolean>
  selected: boolean
  both: boolean
}
export function PracticeBar({
  t,
  bars,
  first,
  last,
  staff,
  settings,
  change,
  range,
  loop,
  selected,
  saved,
  save,
  both,
}: Props) {
  const a = t.coach
  const { open, setOpen, area, trigger } = useControlMenu()
  const [saving, setSaving] = useState(false)
  function toggle(key: keyof Omit<Options, 'timed'>, title: string, disabled = false) {
    return (
      <label>
        <input
          type="checkbox"
          role="switch"
          checked={settings[key]}
          disabled={disabled}
          data-option={key}
          onChange={(e) => change({ [key]: e.target.checked })}
        />
        {title}
      </label>
    )
  }
  const options = useMemo(
    () => Array.from({ length: bars }, (_, i) => <option key={i + 1}>{i + 1}</option>),
    [bars],
  )
  return (
    <div className="training">
      <select
        id="practice-mode"
        aria-label={t.train}
        value={settings.timed ? 'timed' : 'wait'}
        onChange={(e) => change({ timed: e.target.value === 'timed' })}
      >
        <option value="wait">{a.wait}</option>
        <option value="timed">{a.timed}</option>
      </select>
      <select
        id="staff-choice"
        value={staff}
        aria-label={a.staff}
        title={a.staffHelp}
        onChange={(e) => range(first, last, +e.target.value as StaffChoice)}
      >
        {a.hands.map((name, i) => (
          <option key={i} value={i} disabled={!both && i > 0}>
            {name}
          </option>
        ))}
      </select>
      <div className="bar-range">
        <span>{selected ? a.selection : a.bars}</span>
        <select
          id="bar-from"
          aria-label={t.firstBar}
          value={first}
          onChange={(e) => range(+e.target.value, Math.max(last, +e.target.value))}
        >
          {options}
        </select>
        <span>–</span>
        <select
          id="bar-to"
          aria-label={t.lastBar}
          value={last}
          onChange={(e) => range(Math.min(first, +e.target.value), +e.target.value)}
        >
          {options}
        </select>
        <button
          className="reset-bars"
          title={t.resetRange}
          aria-label={t.resetRange}
          onClick={() => range(1, bars)}
        >
          <RotateCcw />
        </button>
      </div>
      <div className="training-options" ref={area}>
        <button ref={trigger} aria-expanded={open} title={a.options} onClick={() => setOpen(!open)}>
          <SlidersHorizontal />
          {a.options}
        </button>
        {open && (
          <div className="training-menu">
            {toggle('hints', a.hints)}
            {both && toggle('backing', a.backing, !staff)}
            {settings.timed && (
              <>
                {toggle('countIn', a.countIn)}
                {toggle('accelerate', a.accelerate, !loop)}
              </>
            )}
            <small>
              {both ? a.staffHelp : ''} {settings.timed ? a.timingHelp : a.waitHelp}
            </small>
          </div>
        )}
      </div>
      <button
        className="save-passage"
        disabled={!save || saved || saving}
        title={saved ? t.saved : !save ? t.noStaff : t.savePractice}
        aria-label={saved ? t.saved : t.savePractice}
        onClick={async () => {
          if (!save) return
          setSaving(true)
          try {
            await save()
          } finally {
            setSaving(false)
          }
        }}
      >
        {saved ? <Check /> : <BookmarkPlus />}
        <span aria-live="polite">{saved ? t.saved : t.savePractice}</span>
      </button>
    </div>
  )
}

type StatusProps = {
  t: Strings
  lang: Lang
  practice: ReturnType<typeof usePractice>
  instrument: ReturnType<typeof useInstrument>
  settings: Options
  playing: boolean
  performing: boolean
}
export function PracticeStatus({
  t,
  lang,
  settings,
  playing,
  practice,
  instrument,
  performing,
}: StatusProps) {
  const { feedback, upcoming } = practice
  const { result, countdown, done, matched, wrong, missed, round } = feedback
  const a = t.coach
  function status() {
    if (done) return a.done
    if (playing && countdown) return a.ready + ' · ' + countdown
    if (performing) {
      if (playing) return t.recital.running
      return practice.inProgress ? t.recital.paused : t.recital.start
    }
    if (!playing) return a.start
    if (wrong !== undefined) return settings.timed ? a.extra : a.retry
    if (missed) return a.missing
    if (settings.hints && upcoming) {
      const pitches = upcoming.notes
        .filter((n) => !matched.includes(n.midi))
        .map((n) => label(n, lang) + n.octave)
        .join(' + ')
      if (pitches) return (settings.timed ? a.next : a.play) + ' ' + pitches
    }
    return settings.timed ? a.timed : a.wait
  }
  const text = status()
  return (
    <div className="practice-status" data-done={done} data-count={countdown}>
      <strong
        className={
          !performing && playing && (wrong !== undefined || missed) ? 'practice-error' : ''
        }
        title={text}
      >
        {text}
      </strong>
      {instrument.base !== undefined && (
        <div className="octaves" title={a.keyboardHelp}>
          <Keyboard />
          <button
            aria-label={a.lower}
            disabled={!instrument.octave}
            onClick={() => instrument.shift(-1)}
          >
            Z −
          </button>
          <b>
            {languages[lang].noteList[0]}
            {instrument.octave}
          </b>
          <button
            aria-label={a.higher}
            disabled={instrument.octave === 7}
            onClick={() => instrument.shift(1)}
          >
            X +
          </button>
        </div>
      )}
      {!performing && (
        <div className="practice-tally">
          {round > 1 && (
            <span>
              {a.round} {round}
            </span>
          )}
          <span title={a.correct}>
            <Check />
            <span>{a.correct}</span>
            <b data-stat="correct">{result.correct}</b>
          </span>
          <span title={a.errors}>
            <X />
            <span>{a.errors}</span>
            <b data-stat="wrong">{result.wrong}</b>
          </span>
          {settings.timed && (
            <span title={a.skipped}>
              <CircleDashed />
              <span>{a.skipped}</span>
              <b data-stat="missed">{result.missed}</b>
            </span>
          )}
        </div>
      )}
    </div>
  )
}
