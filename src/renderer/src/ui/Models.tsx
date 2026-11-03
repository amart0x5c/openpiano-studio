import { createContext, useContext, useEffect, useState } from 'react'
import { FolderOpen, Download, Check, Copy, Cpu, X, Trash2 } from 'lucide-react'
import { models, url, type Status, type Model, type Action } from '../../../shared/ai'
import type { Strings } from '../i18n'

export const Setup = createContext(() => {})
export function useModels() {
  const [state, set] = useState<Status>()
  useEffect(() => {
    let live = true
    const off = window.studio.onStatus(set)
    const refresh = () =>
      void window.studio.aiStatus().then((s) => {
        if (live) set(s)
      })
    window.addEventListener('focus', refresh)
    refresh()
    return () => {
      live = false
      off()
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return state
}
const bytes = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : Math.round(n / 1e6) + ' MB')
const total = (m: Model) => m.files.reduce((n, f) => n + f.bytes, 0)
function installed(m: Model, s: Status) {
  return m.files.every((f) => s.files[f.filename]?.size === f.bytes)
}
const run = (action: Action, id?: string) => void window.studio.manage(action, id)
type Labels = Strings['ai']
function Transfer({ s, t }: { s: Status; t: Labels }) {
  const job = s.progress
  if (!job)
    return s.error ? (
      <p role="alert" className="model-error">
        {t[s.error]}
      </p>
    ) : null
  return (
    <div className="transfer" role="status">
      <div>
        {t[job.phase]} · {bytes(job.bytes)} / {bytes(job.total)}
        <button title={t.cancel} onClick={() => run('cancel')}>
          <X />
        </button>
      </div>
      <progress value={job.bytes} max={job.total} />
    </div>
  )
}
export function FirstModel({ t, close }: { t: Labels; close: () => void }) {
  const state = useModels(),
    [choice, setChoice] = useState('')
  if (!state?.runtime) return null
  const current = choice || state.recommended
  const model = models.find((m) => m.id === current)!
  return (
    <section className="first-ai">
      <strong>{t.local}</strong>
      <p>{t.why}</p>
      <select value={current} onChange={(e) => setChoice(e.target.value)} aria-label={t.local}>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} · {bytes(total(m))}
            {m.id === state.recommended ? ' · ' + t.recommend : ''}
          </option>
        ))}
      </select>
      <button
        className="start-model"
        onClick={() => {
          run(installed(model, state) ? 'use' : 'download', current)
          close()
        }}
      >
        {installed(model, state) ? <Check /> : <Download />}
        {installed(model, state) ? t.startReady : t.run}
      </button>
    </section>
  )
}
function Pack({ model: m, s, t }: { model: Model; s: Status; t: Labels }) {
  const [copied, set] = useState('')
  const [confirm, ask] = useState(false)
  const active = s.active === m.id
  const present = m.files.reduce(
    (n, f) => n + s.files[f.filename].size + s.files[f.filename].partial,
    0,
  )
  const ready = m.files.every((f) => s.files[f.filename].valid)
  const busy = !!s.progress
  const outdated = !!s.revisions[m.id] && s.revisions[m.id] !== m.revision
  const local = installed(m, s) && s.error !== 'invalidFiles' && !outdated
  return (
    <article className={'ai-pack' + (active ? ' current' : '')}>
      <div className="pack-head">
        <strong>{m.name}</strong>
        {active ? (
          <span>
            <Check />
            {t.active}
          </span>
        ) : m.id === s.recommended ? (
          <span>{t.recommend}</span>
        ) : null}
      </div>
      <p>
        {bytes(total(m))} · {t.installed} {bytes(present)} ·{' '}
        {outdated
          ? t.old
          : ready
            ? t.ready
            : installed(m, s)
              ? t.unverified
              : present
                ? t.part
                : t.missing}
      </p>
      <div className="pack-actions">
        {!active && s.runtime && (
          <button
            className="primary"
            disabled={busy}
            onClick={() => run(local ? 'use' : 'download', m.id)}
          >
            {local ? <Check /> : <Download />}
            {local ? t.use : outdated ? t.update : present ? t.downloadMore : t.download}
          </button>
        )}
        {active && (
          <button className="chip" disabled={busy} onClick={() => run('disable')}>
            {t.off}
          </button>
        )}
        <button className="chip" disabled={busy} onClick={() => run('verify', m.id)}>
          {t.verify}
        </button>
        {!!present && (
          <button disabled={busy} title={t.remove} onClick={() => ask(true)}>
            <Trash2 />
          </button>
        )}
      </div>
      {confirm && (
        <div className="remove-pack">
          {t.confirm}
          <div>
            <button
              disabled={busy}
              onClick={() => {
                ask(false)
                run('remove', m.id)
              }}
            >
              {t.remove}
            </button>
            <button onClick={() => ask(false)}>{t.cancel}</button>
          </div>
        </div>
      )}
      <details>
        <summary>{t.manual}</summary>
        <p>{t.manualHint}</p>
        <p>
          {m.repository} · Apache-2.0 · {m.revision.slice(0, 10)}
        </p>
        {m.files.map((f, i) => (
          <div className="model-file" key={f.filename}>
            <b>
              {i ? t.projection : t.weights} · {bytes(f.bytes)}
            </b>{' '}
            · {s.files[f.filename].valid ? t.ready : bytes(s.files[f.filename].size)}
            <br />
            <code>{f.filename}</code>
            <small>{url(m, f)}</small>
            <small>SHA-256 · {f.sha256}</small>
            <button
              className="chip"
              onClick={async () => {
                await navigator.clipboard.writeText(url(m, f))
                set(f.filename)
              }}
            >
              <Copy />
              {copied === f.filename ? t.copied : t.copy}
            </button>
          </div>
        ))}
      </details>
    </article>
  )
}
export function ModelManager({ t }: { t: Labels }) {
  const s = useModels()
  if (!s) return null
  return (
    <section className="models">
      <h3>
        <Cpu />
        {t.local}
      </h3>
      <p>{s.runtime ? t.note : t.noEngine}</p>
      <label className="setting">
        {t.autoReview}
        <input
          type="checkbox"
          role="switch"
          checked={s.autoReview}
          disabled={!!s.progress}
          onChange={() => run(s.autoReview ? 'pauseReview' : 'resumeReview')}
        />
      </label>
      <div className="pack-head">
        <span>llama.cpp · b13525</span>
        <select
          aria-label={t.local}
          disabled={!!s.progress}
          value={s.cpu ? 'cpu' : 'auto'}
          onChange={(e) => run(e.target.value === 'cpu' ? 'cpu' : 'auto')}
        >
          <option value="auto">{t.auto}</option>
          <option value="cpu">{t.cpu}</option>
        </select>
      </div>
      {s.active && (
        <p className="device-status" role="status">
          {s.device ? (
            <>
              <strong>{s.device === 'CPU' ? 'CPU' : 'GPU · Vulkan'}</strong>
              {s.gpuName && ' · ' + s.gpuName}
            </>
          ) : (
            t.idle
          )}
        </p>
      )}
      <div className="folder">
        <div>
          <strong>{t.installedAi}</strong>
          <span>{s.folder}</span>
        </div>
        <button title={t.folder} onClick={() => run('folder')}>
          <FolderOpen />
        </button>
      </div>
      <p>{t.activeHint}</p>
      <Transfer s={s} t={t} />
      {models.map((model) => (
        <Pack key={model.id} model={model} t={t} s={s} />
      ))}
    </section>
  )
}
export function ModelActivity({ t }: { t: Labels }) {
  const s = useModels(),
    setup = useContext(Setup)
  if (!s?.progress && !s?.error) return null
  return (
    <button className="model-activity" onClick={setup}>
      {s.progress
        ? t[s.progress.phase] +
          ' · ' +
          Math.floor((100 * s.progress.bytes) / s.progress.total) +
          '%'
        : t.section + ' · !'}
    </button>
  )
}
