import { useEffect, useState } from 'react'
import { FolderOpen, Download, Check, Copy, ArrowLeft, X, Trash2 } from 'lucide-react'
import { models, url, type Status, type Model, type Action } from '../../../shared/ai'
import { estimate, GiB, type Fit } from '../../../shared/resources'
import type { Strings } from '../i18n'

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
export const bytes = (n: number, t: Labels) =>
  n >= GiB
    ? (n / GiB).toLocaleString(t.resources.locale, { maximumFractionDigits: 2 }) +
      ' ' +
      t.resources.gib
    : Math.round(n / 1024 ** 2) + ' ' + t.resources.mib
export const total = (m: Model) => m.files.reduce((n, f) => n + f.bytes, 0)
export function installed(m: Model, s: Status) {
  return m.files.every((f) => s.files[f.filename]?.size === f.bytes)
}
const run = (action: Action, id?: string) => void window.studio.manage(action, id)
type Labels = Strings['ai']
export function Requirements({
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
  const mode = labels[fit.mode]
  const info = (
    <div className="requirements">
      <div className="memory-info">
        {!compact && <strong>{mode}</strong>}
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
      </div>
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
  return info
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
export function occupied(s: Status) {
  return Object.values(s.files).reduce((sum, f) => sum + f.size + f.partial, 0)
}
function onDisk(m: Model, s: Status) {
  return m.files.some((f) => s.files[f.filename].size || s.files[f.filename].partial)
}

export function ModelSummary({ t, openModels }: { t: Labels; openModels: () => void }) {
  const s = useModels()
  if (!s) return null
  return (
    <div className="model-summary">
      <div>
        <strong>{t.catalogModels}</strong>
        <p>
          {t.packs} · {models.filter((m) => installed(m, s)).length} · {bytes(occupied(s), t)}
        </p>
      </div>
      <button className="chip open-models" onClick={openModels}>
        {t.manager}
      </button>
    </div>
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
    <article data-model={m.id} className={'ai-pack' + (active ? ' current' : '')}>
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
        {m.id === 'gemma26'
          ? t.large
          : m.id === 'ministral' || m.id === 'gemma'
            ? t.small
            : t.medium}
      </p>
      <p className="pack-state">
        {s.loaded === m.id && t.inMemory + ' · ' + (s.device === 'Vulkan' ? 'GPU' : 'CPU') + ' · '}
        {present > 0 && t.installed + ' ' + bytes(present, t) + ' · '}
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
        {s.loaded === m.id && (
          <button className="chip" onClick={() => run('unload')}>
            {t.unload}
          </button>
        )}
        <button className="chip" disabled={busy || !present} onClick={() => run('verify', m.id)}>
          {t.verify}
        </button>
        {!!present && (
          <button disabled={busy} className="remove-model" onClick={() => ask(true)}>
            <Trash2 />
            {t.remove}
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
export function ModelManager({
  t,
  backLabel,
  close,
}: {
  t: Labels
  backLabel: string
  close: () => void
}) {
  const s = useModels()
  const [catalog, showCatalog] = useState<boolean>()
  const available = s ? models.filter((m) => onDisk(m, s)) : []
  const browse = catalog ?? !available.length
  const packs = browse
    ? [...models].sort((a, b) => Number(b.id === s?.recommended) - Number(a.id === s?.recommended))
    : available
  return (
    <main className="models page-content" aria-labelledby="model-heading">
      <div className="manager-head">
        <button className="back-models" onClick={close} autoFocus>
          <ArrowLeft />
          {backLabel}
        </button>
      </div>
      <h1 id="model-heading">{t.manager}</h1>
      {s && (
        <>
          <p>{s.runtime ? t.note : t.noEngine}</p>
          <section className="card model-overview">
            <div>
              <div className="storage-totals">
                <div>
                  {t.spaceUsed}
                  <strong>{bytes(occupied(s), t)}</strong>
                </div>
                <div>
                  {t.resources.disk}
                  <strong>
                    {s.resources.disk === undefined ? '—' : bytes(s.resources.disk, t)}
                  </strong>
                </div>
              </div>
              <div className="folder">
                <div>
                  <strong>{t.installedAi}</strong>
                  <span>{s.folder}</span>
                </div>
                <button title={t.folder} onClick={() => run('folder')}>
                  <FolderOpen />
                </button>
              </div>
              {s.legacyFiles && (
                <p className="model-error" role="alert">
                  {t.legacyFiles}
                </p>
              )}
            </div>
            <div>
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
              {!s.cpu && s.resources.gpu && s.resources.gpu.name !== s.gpuName && (
                <p className="detected">
                  {t.resources.detected} · {s.resources.gpu.name}
                </p>
              )}
              <p>{t.activeHint}</p>
            </div>
          </section>
          <section className="card model-collection" aria-label={t.catalogModels}>
            <Transfer s={s} t={t} />
            <div className="model-tabs">
              <button aria-pressed={!browse} onClick={() => showCatalog(false)}>
                {t.onDevice} · {available.length}
              </button>
              <button aria-pressed={browse} onClick={() => showCatalog(true)}>
                {t.catalog} · {models.length}
              </button>
            </div>
            {!browse && !available.length && <p>{t.emptyPacks}</p>}
            {packs.map((model) => (
              <Pack key={model.id} model={model} t={t} s={s} />
            ))}
          </section>
        </>
      )}
    </main>
  )
}
export function ModelActivity({ t, openModels }: { t: Labels; openModels: () => void }) {
  const s = useModels()
  if (!s?.progress && !s?.error) return null
  return (
    <button className="model-activity" onClick={openModels}>
      {s.progress
        ? t[s.progress.phase] +
          ' · ' +
          Math.floor((100 * s.progress.bytes) / s.progress.total) +
          '%'
        : t.section + ' · !'}
    </button>
  )
}
