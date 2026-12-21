import { useEffect, useState } from 'react'
import { ArrowUpCircle, RefreshCw, Download, X } from 'lucide-react'
import { canNotify, type UpdateStatus, type UpdateAction } from '../../../shared/update'
import type { Strings } from '../i18n'
import './updates.css'

export function useUpdates() {
  const [state, set] = useState<UpdateStatus>({ phase: 'idle', automatic: true })
  async function act(action: UpdateAction) {
    try {
      set(await window.studio.update(action))
    } catch {
      set((s) => ({ ...s, phase: 'error', problem: 'files' }))
    }
  }
  useEffect(() => {
    const off = window.studio.onUpdate(set)
    void act('status')
    return off
  }, [])
  return { state, act }
}
export type UpdateControl = ReturnType<typeof useUpdates>
type Props = { t: Strings['update']; updates: UpdateControl }
export function UpdateNotice({ t, updates: { state, act }, show }: Props & { show: () => void }) {
  if (!canNotify(state)) return null
  const status = state.phase === 'ready' ? t.ready : t.available
  const label = [status, state.version].join(' ') + ' · ' + t.details
  return (
    <div className="update-notice" role="status">
      <button className="update-details" title={label} aria-label={label} onClick={show}>
        <ArrowUpCircle />
        <span>{t.notice}</span>
        <span className="update-version">{state.version}</span>
      </button>
      <button
        className="update-dismiss"
        title={t.later}
        aria-label={t.later}
        onClick={() => act('dismiss')}
      >
        <X />
      </button>
    </div>
  )
}
export function UpdatePanel({ t, updates: { state: s, act } }: Props) {
  const busy = ['installing', 'downloading', 'checking'].includes(s.phase)
  const size = (n: number) =>
    (n < 1048576 ? n / 1024 : n / 1048576).toLocaleString(document.documentElement.lang, {
      maximumFractionDigits: 1,
    }) +
    ' ' +
    (n < 1048576 ? t.kib : t.mib)
  return (
    <div className="app-updates">
      <div role="status">
        <strong>
          {s.phase === 'error' ? t[s.problem ?? 'files'] : t[s.phase]} {s.version}
        </strong>
      </div>
      {s.checked && (
        <small>
          {t.last} · {new Date(s.checked).toLocaleString(document.documentElement.lang)}
        </small>
      )}
      {s.notes && (
        <details open={s.phase === 'available'}>
          <summary>{t.notes}</summary>
          <p>
            {s.notes
              .replace(/^#+.*\r?\n/, '')
              .replaceAll('**', '')
              .trim()}
          </p>
        </details>
      )}
      {s.phase === 'downloading' && (
        <>
          <progress max={s.bytes} value={s.received ?? 0} />
          <small>
            {size(s.received ?? 0)} / {size(s.bytes!)}
          </small>
        </>
      )}
      {s.phase === 'ready' && <p>{t.readyHint}</p>}
      <div className="update-actions">
        {s.phase === 'ready' && (
          <button className="primary" onClick={() => act('install')}>
            <RefreshCw />
            {t.restart}
          </button>
        )}
        {s.phase === 'downloading' && <button onClick={() => act('cancel')}>{t.cancel}</button>}
        {s.bytes && (s.phase === 'available' || s.phase === 'error') ? (
          <button className="primary" onClick={() => act('download')}>
            <Download />
            {s.phase === 'error' ? t.retry : t.download} · {size(s.bytes)}
          </button>
        ) : null}
        {!busy && (
          <button onClick={() => act('check')}>
            <RefreshCw />
            {s.phase === 'error' && !s.bytes ? t.retry : t.check}
          </button>
        )}
      </div>
      <label className="setting">
        {t.automatic}
        <input
          role="switch"
          type="checkbox"
          checked={s.automatic}
          onChange={(e) => act(e.target.checked ? 'enable' : 'disable')}
        />
      </label>
    </div>
  )
}
