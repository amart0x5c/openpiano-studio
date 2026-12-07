import { createContext, useContext, useState, useRef, useEffect, type ReactNode } from 'react'
import { Check, RefreshCw, Settings2 } from 'lucide-react'
import {
  endpoint,
  external,
  providers,
  keyRequired,
  initialRoute,
  type Route,
  type Provider,
  type ProviderModel,
  type ProviderAction,
  type Problem,
  type Role,
} from '../../../shared/providers'
import type { Strings } from '../i18n'
import { models, type Status } from '../../../shared/ai'
import { installed, useModels } from './Models'

type Routes = Record<Role, Route>
function readRoute(role: Role): Route {
  try {
    const saved = JSON.parse(localStorage.getItem('route.' + role) ?? 'null')
    if (
      saved &&
      providers.includes(saved.provider) &&
      endpoint(saved) &&
      typeof saved.model === 'string' &&
      saved.model.trim()
    )
      return { provider: saved.provider, model: saved.model, address: saved.address ?? '' }
  } catch {
    /* Ignore incomplete preferences. */
  }
  return initialRoute()
}

type Permission = {
  problem?: string
  route: Route
  pages: number
  image: boolean
  done: (allowed: boolean) => void
}
type Connections = {
  routes: Routes
  save: (role: Role, route: Route) => void
  confirm: (route: Route, pages: number, image?: boolean) => Promise<boolean>
  configure: (role: Role) => void
}
const Context = createContext<Connections | null>(null)
export function useProviders() {
  return useContext(Context)!
}
export function ProviderSettings({
  children,
  t,
  configure,
}: {
  children: ReactNode
  t: Strings
  configure: Connections['configure']
}) {
  const [routes, setRoutes] = useState<Routes>(() => ({
    chat: readRoute('chat'),
    review: readRoute('review'),
  }))
  const [permission, show] = useState<Permission>()
  const dialog = useRef<HTMLDialogElement>(null)
  const a = t.providers
  function save(role: Role, route: Route) {
    localStorage.setItem('route.' + role, JSON.stringify(route))
    setRoutes((prev) => ({ ...prev, [role]: route }))
  }
  async function confirm(route: Route, pages: number, image = false): Promise<boolean> {
    if (!external(route)) return true
    let problem: string | undefined
    if (keyRequired(route.provider)) {
      try {
        const status = await window.studio.provider('status', route)
        if (!status.hasKey) problem = t.ai[status.problem ?? 'needsKey']
      } catch {
        problem = t.ai.unknownFailure
      }
    }
    return new Promise((done) => show({ route, pages, image, done, problem }))
  }
  function decide(allowed: boolean) {
    permission?.done(allowed)
    show(undefined)
  }
  useEffect(() => {
    if (permission) dialog.current?.showModal()
  }, [permission])
  return (
    <Context.Provider value={{ routes, save, confirm, configure }}>
      {children}
      {permission && (
        <dialog
          className="send-confirmation"
          ref={dialog}
          aria-labelledby="send-heading"
          onCancel={(e) => {
            e.preventDefault()
            decide(false)
          }}
        >
          <h2 id="send-heading">{permission.problem ? a.settings : a.sendTitle}</h2>
          <strong>
            {a[permission.route.provider]} · {permission.route.model}
          </strong>
          <small>{endpoint(permission.route)}</small>
          {permission.problem ? (
            <p role="alert">{permission.problem}</p>
          ) : (
            <>
              <p>
                {permission.pages ? a.reviewData + ' — ' + permission.pages : a.chatData}
                {permission.image && ' ' + a.imageData}
              </p>
              <p>{a.billing}</p>
            </>
          )}
          <footer>
            <button className="chip" autoFocus onClick={() => decide(false)}>
              {t.cancel}
            </button>
            {permission.problem ? (
              <button
                className="primary"
                onClick={() => {
                  decide(false)
                  configure(permission.pages ? 'review' : 'chat')
                }}
              >
                {a.settings}
              </button>
            ) : (
              <button className="primary" onClick={() => decide(true)}>
                {a.send}
              </button>
            )}
          </footer>
        </dialog>
      )}
    </Context.Provider>
  )
}

type ConnectionProps = { role: Role; t: Strings; openModels: () => void }

export function ProviderEditor({
  t,
  role,
  select,
  openModels,
  children,
}: ConnectionProps & { select: (role: Role) => void; children: ReactNode }) {
  const { routes } = useProviders()
  const status = useModels()
  const [setup, setSetup] = useState(false)
  const a = t.providers
  const configured = (r: Role) => routes[r].provider !== 'builtin' || !!status?.active
  const needsSetup = !configured(role) && !setup
  if (!status) return <p role="status">{a.checking}</p>
  return (
    <div className="providers">
      <div className="provider-tabs">
        {(['chat', 'review'] as const).map((r) => (
          <button
            key={r}
            data-route={r}
            aria-pressed={role === r}
            onClick={() => {
              if (role !== r) setSetup(false)
              select(r)
            }}
          >
            {a[r]}
            {(configured('chat') || configured('review')) && (
              <small>{configured(r) ? a[routes[r].provider] : a.unconfigured}</small>
            )}
          </button>
        ))}
      </div>
      {needsSetup ? (
        <div className="provider-setup">
          <strong>{a.unconfigured}</strong>
          <p>{role === 'chat' ? a.chatSetup : a.reviewSetup}</p>
          {status.progress && <p role="status">{t.ai[status.progress.phase]}…</p>}
          {status.error && <p role="alert">{t.ai[status.error]}</p>}
          <button className="primary setup-ai" onClick={() => setSetup(true)}>
            <Settings2 /> {a.setup}
          </button>
        </div>
      ) : (
        <>
          <Connection key={role} role={role} t={t} openModels={openModels} status={status} />
          {children}
        </>
      )}
    </div>
  )
}

function localModelHint(status: Status, t: Strings) {
  if (!status.runtime) return t.ai.noEngine
  const selected = models.find((m) => m.id === status.active)
  if (selected) return selected.name + ' · ' + t.providers.localReady
  if (status.progress) return t.ai[status.progress.phase] + '…'
  if (status.error) return t.ai[status.error]
  return models.some((m) => installed(m, status))
    ? t.providers.localChoose
    : t.providers.localDownload
}

function Connection({ role, t, openModels, status }: ConnectionProps & { status: Status }) {
  const a = t.providers
  const { routes, save } = useProviders()
  const saved = routes[role]
  const [route, edit] = useState(saved)
  const { provider, model, address } = route
  const builtin = provider === 'builtin',
    lm = provider === 'lmstudio'
  const [list, setList] = useState<ProviderModel[]>([])
  const [manual, typeId] = useState(false)
  const [key, write] = useState('')
  const [hasKey, setHasKey] = useState(false)
  const [unreadable, setUnreadable] = useState(false)
  const [remember, setRemember] = useState(true)
  const [savedRemember, setSavedRemember] = useState(true)
  const preference = 'sessionOnly.' + provider + '.' + endpoint(route)
  const [busy, wait] = useState<ProviderAction>()
  const [error, fail] = useState<Problem | ''>('')
  const [notice, notify] = useState('')
  const request = useRef(0)
  const known = list.find((m) => m.id === model)
  const needsImage = role === 'review' && known?.vision === false
  const invalidModel = !!model && lm && list.length > 0 && !known
  const changed =
    provider !== saved.provider ||
    address !== saved.address ||
    model !== saved.model ||
    !!key ||
    (hasKey && remember !== savedRemember)
  async function run(action: ProviderAction) {
    const seq = ++request.current
    wait(action)
    fail('')
    notify('')
    try {
      const result = await window.studio.provider(
        action,
        route,
        action === 'status' || action === 'forget' ? undefined : key.trim(),
        remember,
      )
      if (seq !== request.current) return
      if (result.hasKey !== undefined) {
        setHasKey(result.hasKey)
        setUnreadable(false)
      }
      if (result.models) setList(result.models)
      if (result.problem) {
        if (result.problem === 'keyUnreadable') setUnreadable(true)
        if (action === 'list') setList([])
        fail(result.problem)
        return
      }
      if (action === 'status') {
        if (result.remembered !== undefined) {
          setSavedRemember(result.remembered)
          setRemember(result.remembered)
        }
        if (lm && (address === initialRoute('lmstudio').address || address === saved.address))
          void run('list')
        return
      }
      if (action === 'forget' || action === 'saveKey') write('')
      if (action === 'saveKey') {
        if (remember) localStorage.removeItem(preference)
        else localStorage.setItem(preference, 'true')
        setSavedRemember(remember)
        save(role, { ...route, model: model.trim(), address: address.trim() })
        notify(a.saved)
      } else if (result.models) {
        const items = result.models
        const supported = items.filter((m) => role === 'chat' || m.vision !== false)
        const first = supported.find((m) => m.loaded) ?? supported[0] ?? items[0]
        if (
          !model ||
          (!lm && role === 'review' && items.find((m) => m.id === model)?.vision === false)
        )
          edit({ ...route, model: first.id })
        typeId(!lm && !!model && !items.some((m) => m.id === model))
        notify(a.connected + ' · ' + a.modelsFound + ' — ' + items.length)
      }
    } catch {
      if (seq === request.current) fail('unknownFailure')
    } finally {
      if (seq === request.current) wait(undefined)
    }
  }
  useEffect(() => {
    setList([])
    setHasKey(false)
    setUnreadable(false)
    const persist = localStorage.getItem(preference) !== 'true'
    setRemember(persist)
    setSavedRemember(persist)
    typeId(false)
    write('')
    fail('')
    notify('')
    wait(undefined)
    if (!builtin && endpoint(route)) void run('status')
    return () => {
      request.current++
    }
  }, [provider, address])
  function change(p: Provider) {
    const previous = Object.values(routes).find((r) => r.provider === p)
    edit(previous ?? initialRoute(p))
  }
  function updateModel(value: string) {
    edit({ ...route, model: value })
    notify('')
    fail('')
  }
  // Saving a key does not contact a cloud service. Only report readiness
  // after a successful model lookup, never just because the key exists.
  const missingKey = !changed && !busy && keyRequired(provider) && !hasKey
  const inactive = lm && known?.loaded === false
  const temporary = error === 'unreachable' || error === 'busyServer' || error === 'networkTimeout'
  const localModel = models.find((m) => m.id === status.active)
  const localReady = !!(status.runtime && localModel && installed(localModel, status))
  function connectionState() {
    if (busy) return 'checking'
    if (temporary) return 'unavailable'
    if (error || invalidModel || needsImage) return 'connectionError'
    if (inactive || (builtin && status.active && !localReady)) return 'unavailable'
    if ((builtin && !localReady) || missingKey) return 'unconfigured'
    if (changed) return 'unsaved'
    if (builtin || known) return 'ready'
    return 'configured'
  }
  const state = connectionState()
  const credentials = (
    <>
      <label>
        {a.key}
        <input
          type="password"
          id="provider-key"
          autoComplete="off"
          spellCheck={false}
          maxLength={4096}
          placeholder={hasKey ? (savedRemember ? a.hasKey : a.temporaryKey) : ''}
          value={key}
          disabled={!!busy}
          onChange={(e) => {
            write(e.target.value)
            setList([])
            notify('')
            fail('')
          }}
        />
      </label>
      <label className="setting">
        {a.rememberKey}
        <input
          id="remember-key"
          type="checkbox"
          role="switch"
          checked={remember}
          disabled={!!busy}
          onChange={(e) => {
            setRemember(e.target.checked)
            fail('')
            notify('')
          }}
        />
      </label>
      <p>
        {remember ? a.rememberHint : a.temporaryHint} {a.hint}
      </p>
    </>
  )
  return (
    <>
      <label className="setting">
        {a.provider}
        <select id="provider" value={provider} onChange={(e) => change(e.target.value as Provider)}>
          {providers.map((p) => (
            <option key={p} value={p}>
              {a[p]}
            </option>
          ))}
        </select>
      </label>
      <div className="provider-state" data-state={state} role="status">
        <strong>{a[state]}</strong>
        {builtin && (
          <p className="local-model-status">
            {status.active && !localReady && status.runtime
              ? t.ai.invalidFiles
              : localModelHint(status, t)}
          </p>
        )}
        {missingKey && !error && <p>{t.ai.needsKey}</p>}
        {inactive && !needsImage && !error && <p>{t.ai.notLoaded}</p>}
      </div>
      {!builtin && (
        <>
          {(lm || provider === 'custom') && (
            <label>
              {a.address}
              <input
                id="provider-address"
                value={address}
                placeholder={lm ? 'http://127.0.0.1:1234' : 'https://example.org/v1'}
                onChange={(e) => edit({ ...route, address: e.target.value, model: '' })}
              />
            </label>
          )}
          {lm && !list.length && !error && <p>{a.lmHint}</p>}
          {keyRequired(provider) ? (
            credentials
          ) : (
            <details key={provider} open={!!error || unreadable || hasKey || !!key || undefined}>
              <summary>
                {a.key} · {a.optional}
              </summary>
              {credentials}
            </details>
          )}
          <div className="provider-actions">
            <button
              className="chip probe"
              disabled={!!busy || !endpoint(route)}
              onClick={() => run('list')}
            >
              <RefreshCw />
              {busy === 'list' ? a.checking : a.verify}
            </button>
            {(hasKey || unreadable) && (
              <button className="forget-key" disabled={!!busy} onClick={() => run('forget')}>
                {a.forget}
              </button>
            )}
          </div>
          {list.length > 0 && (
            <label className="setting">
              {a.modelsFound}
              <select
                id="model-list"
                disabled={!!busy}
                value={manual ? '' : model}
                onChange={(e) => {
                  typeId(!e.target.value)
                  updateModel(e.target.value)
                }}
              >
                {!list.some((m) => m.id === model) && model && lm && (
                  <option value={model}>{model}</option>
                )}
                {list.map((m) => (
                  <option
                    key={m.id}
                    value={m.id}
                    disabled={role === 'review' && m.vision === false}
                  >
                    {m.id}
                    {lm ? ' · ' + (m.loaded ? a.loaded : a.onDisk) : ''}
                    {m.vision === undefined ? '' : ' · ' + (m.vision ? a.vision : a.textOnly)}
                  </option>
                ))}
                {!lm && <option value="">{a.manual}</option>}
              </select>
            </label>
          )}
          {!lm && (!list.length || manual) && (
            <label>
              {a.manual}
              <input
                id="model-id"
                value={model}
                maxLength={256}
                onChange={(e) => updateModel(e.target.value)}
              />
            </label>
          )}
          {lm && known?.loaded === false && !needsImage && (
            <button className="chip load-instance" disabled={!!busy} onClick={() => run('load')}>
              {busy === 'load' ? a.loading : a.load}
            </button>
          )}
          {invalidModel && <p role="alert">{t.ai.modelMissing}</p>}
          {needsImage && <p role="alert">{a.needsImages}</p>}
          {!endpoint(route) && address && <p role="alert">{t.ai.addressError}</p>}
        </>
      )}
      {role === 'review' &&
        (external(route) ? (
          <p>{a.cloudReview}</p>
        ) : (
          !changed &&
          (builtin ? localReady : !!saved.model) && (
            <label className="setting auto-review">
              {t.ai.autoReview}
              <input
                type="checkbox"
                role="switch"
                disabled={!!status.progress}
                checked={status.autoReview}
                onChange={() =>
                  window.studio.manage(status.autoReview ? 'pauseReview' : 'resumeReview')
                }
              />
            </label>
          )
        ))}
      {error && <p role="alert">{t.ai[error]}</p>}
      <div className="provider-actions">
        {builtin ? (
          <button className="chip open-models" onClick={openModels}>
            {t.components}
          </button>
        ) : (
          <span role="status">{notice || (!changed && model ? model : '')}</span>
        )}
        {(!builtin || changed) && (
          <button
            className="primary save-provider"
            disabled={
              !changed ||
              !!busy ||
              (!builtin &&
                (!endpoint(route) || !model.trim() || needsImage || (lm && !known?.loaded)))
            }
            onClick={() => (builtin ? save(role, initialRoute()) : run('saveKey'))}
          >
            <Check />
            {a.apply}
          </button>
        )}
      </div>
    </>
  )
}
