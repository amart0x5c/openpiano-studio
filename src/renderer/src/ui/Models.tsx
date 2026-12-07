import { createContext, useContext, useEffect, useState } from 'react'
import { FolderOpen, Download, Check, Copy, Cpu, X, Trash2 } from 'lucide-react'
import { models, url, type Status, type Model, type Action } from '../../../shared/ai'
import { estimate, GiB, type Fit } from '../../../shared/resources'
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
const bytes = (n: number, t: Labels) =>
  n >= GiB
    ? (n / GiB).toLocaleString(t.resources.locale, { maximumFractionDigits: 2 }) +
      ' ' +
      t.resources.gib
    : Math.round(n / 1024 ** 2) + ' ' + t.resources.mib
const total = (m: Model) => m.files.reduce((n, f) => n + f.bytes, 0)
export function installed(m: Model, s: Status) {
  return m.files.every((f) => s.files[f.filename]?.size === f.bytes)
}
const run = (action: Action, id?: string) => void window.studio.manage(action, id)
type Labels = Strings['ai']
function Requirements({
  model,
  s,
  t,
  compact = false,
}: {
  model: Model
  s: Status
  t: Labels
  compact?: boolean
}) {
  const fit = estimate(model, s)
  const { gpu, ram, disk } = s.resources
  const labels = t.resources
  const amount = (n: number) =>
    (n / GiB).toLocaleString(labels.locale, { maximumFractionDigits: 2 })
  const row = (
    name: string,
    need: number,
    free: number | undefined,
    state: Fit,
    extra?: string,
  ) => (
    <div data-fit={state}>
      <span>{name}</span>
      <span>
        {need > 0 && need < GiB / 100 ? '<' + amount(GiB / 100) : amount(need)} /{' '}
        {free === undefined ? '—' : amount(free)}
      </span>
      <b>{extra ?? labels[state]}</b>
    </div>
  )
  const info = (
    <div className="requirements">
      <div className="resource-title">{labels.amounts}</div>
      {row(labels.ram, fit.ram, ram, fit.ramFit)}
      {!s.cpu &&
        row(
          labels.vram,
          fit.vram,
          gpu?.free,
          fit.gpuFit,
          gpu?.shared
            ? labels.sharedRam
            : gpu === null
              ? labels.noGpu
              : fit.gpuFit === 'limited'
                ? labels.partial
                : undefined,
        )}
      <div className="disk-info">
        <div>
          <span>{labels.modelSize}</span>
          <span>{bytes(total(model), t)}</span>
        </div>
        <div>
          <span>{fit.bytes ? labels.left : labels.downloadStatus}</span>
          {fit.bytes ? (
            <span>{fit.bytes < 1024 ** 2 ? '<1 ' + labels.mib : bytes(fit.bytes, t)}</span>
          ) : (
            <span className="pack-downloaded">
              <Check />
              {labels.downloaded}
            </span>
          )}
        </div>
        <div data-fit={fit.diskFit}>
          <span>{labels.disk}</span>
          <span>{disk === undefined ? '—' : bytes(disk, t)}</span>
          {!!fit.bytes && <b>{labels[fit.diskFit]}</b>}
        </div>
      </div>
    </div>
  )
  const mode = labels[fit.mode]
  if (compact)
    return (
      <details
        className="first-fit"
        key={model.id}
        open={fit.ramFit === 'low' || fit.diskFit === 'low'}
      >
        <summary>
          {fit.diskFit === 'low' ? labels.noSpace : fit.ramFit !== 'ok' ? labels.lowRam : mode} ·{' '}
          {labels.details}
        </summary>
        {info}
      </details>
    )
  return (
    <div className="pack-fit">
      <strong>{mode}</strong>
      {info}
    </div>
  )
}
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
        {t[job.phase]} · {bytes(job.bytes, t)} / {bytes(job.total, t)}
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
  const current = choice || state.recommended || 'ministral'
  const model = models.find((m) => m.id === current)!
  return (
    <section className="first-ai">
      <strong>{t.local}</strong>
      <p>{t.why}</p>
      <select value={current} onChange={(e) => setChoice(e.target.value)} aria-label={t.local}>
        {models.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} · {bytes(total(m), t)}
            {m.id === state.recommended ? ' · ' + t.recommend : ''}
          </option>
        ))}
      </select>
      <Requirements model={model} s={state} t={t} compact />
      <button
        className="start-model"
        disabled={estimate(model, state).diskFit === 'low'}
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
        {present > 0 && !installed(m, s) && t.installed + ' ' + bytes(present, t) + ' · '}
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
      <Requirements model={m} s={s} t={t} />
      <div className="pack-actions">
        {!active && s.runtime && (
          <button
            className="primary"
            disabled={busy || (!local && estimate(m, s).diskFit === 'low')}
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
              {i ? t.projection : t.weights} · {bytes(f.bytes, t)}
            </b>{' '}
            · {s.files[f.filename].valid ? t.ready : bytes(s.files[f.filename].size, t)}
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
export function ModelManager({ t, automatic }: { t: Labels; automatic: boolean }) {
  const s = useModels()
  if (!s) return null
  return (
    <section className="models">
      <h3>
        <Cpu />
        {t.local}
      </h3>
      <p>{s.runtime ? t.note : t.noEngine}</p>
      {automatic && s.runtime && models.some((m) => m.id === s.active && installed(m, s)) && (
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
      )}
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
      {!s.cpu && s.resources.gpu && (
        <p className="detected">
          {t.resources.detected} · {s.resources.gpu.name}
        </p>
      )}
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
