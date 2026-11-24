import { useEffect, useRef, useState } from 'react'
import { Hand, ChevronUp, LoaderCircle, CircleAlert } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { StaffChoice } from '../../../shared/studio'
import type { Preferences, Configure } from '../ui/Settings'
import type { Strings } from '../i18n'
import type { usePrinted } from './usePrinted'
import type { useFingering } from './useFingering'

type Props = {
  prefs: Preferences
  configure: Configure
  t: Strings
  enabled: boolean
  side: StaffChoice
  fixedSide: boolean
  status: ReturnType<typeof useFingering>
  printed: ReturnType<typeof usePrinted>
}

export function HandControls({
  prefs,
  configure,
  t,
  enabled,
  side,
  fixedSide,
  status,
  printed,
}: Props) {
  const [open, setOpen] = useState(false)
  const area = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const visible = prefs.showHands && prefs.keys && enabled
  const text = t.fingering
  function sourceHint() {
    if (printed.scanning) return text.scan
    if (printed.failed) return text.scanError
    if (printed.saveError) return text.saveError
    if (printed.skipped) return text.skipped
    if (printed.written) return text.written
    if (!printed.available) return text.empty
    return printed.active ? text.fill : text.automatic
  }
  useEffect(() => {
    if (!open) return
    function outside(event: Event) {
      if (event.target instanceof Node && !area.current?.contains(event.target)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])
  return (
    <div ref={area} className="hand-controls">
      <button
        className="hand-toggle"
        disabled={!enabled}
        aria-pressed={visible}
        title={!enabled ? text.disabled : visible ? text.hide : text.show}
        onClick={() => configure({ showHands: !visible, keys: true })}
      >
        {status.loading ? (
          <LoaderCircle className="hand-loading" aria-label={text.loading} />
        ) : (
          <Hand />
        )}
      </button>
      <button
        className="hand-options"
        ref={trigger}
        title={text.settings}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        {status.failed ? <CircleAlert aria-label={text.failed} /> : <ChevronUp />}
      </button>
      {open && (
        <div className="hand-menu" role="dialog" aria-label={text.settings}>
          <strong>{text.settings}</strong>
          <div role="group" className="hand-sides" aria-label={text.side}>
            {t.coach.hands.map((name, i) => (
              <button
                key={i}
                disabled={fixedSide}
                aria-pressed={side === i}
                onClick={() => configure({ handSide: i as StaffChoice })}
              >
                {name}
              </button>
            ))}
          </div>
          {fixedSide && <small>{text.fixed}</small>}
          <label>
            {text.onHands}
            <input
              type="checkbox"
              checked={prefs.handNumbers}
              onChange={(e) => configure({ handNumbers: e.target.checked })}
            />
          </label>
          <label>
            {text.byNotes}
            <input
              type="checkbox"
              checked={prefs.noteFingers}
              onChange={(e) => configure({ noteFingers: e.target.checked })}
            />
          </label>
          <div className="printed-option">
            <label>
              {text.printed}
              <input
                type="checkbox"
                data-printed
                aria-describedby="printed-hint"
                checked={printed.active || printed.written}
                disabled={!printed.available || printed.saving}
                onChange={(e) => void printed.change({ enabled: e.target.checked })}
              />
            </label>
            <small id="printed-hint" role="status" aria-busy={printed.scanning}>
              {sourceHint()}
            </small>
            {(printed.skipped || printed.failed) && (
              <button className="chip" onClick={printed.retry}>
                {printed.skipped ? text.recognize : text.retry}
              </button>
            )}
          </div>
          <label className="hand-transparency">
            <span>
              {text.transparency}
              <output>{prefs.handTransparency}%</output>
            </span>
            <input
              type="range"
              min={0}
              max={90}
              step={5}
              value={prefs.handTransparency}
              aria-label={text.transparency}
              style={{ '--fill': (prefs.handTransparency / 90) * 100 + '%' } as CSSProperties}
              onChange={(e) => configure({ handTransparency: +e.target.value })}
            />
          </label>
          <small>{enabled ? text.advice : text.disabled}</small>
        </div>
      )}
      {status.failed && (
        <div role="alert" className="hand-failed">
          {text.failed}
          <button onClick={status.retry}>{text.retry}</button>
        </div>
      )}
    </div>
  )
}
