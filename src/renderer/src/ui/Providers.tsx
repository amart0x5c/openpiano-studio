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
import { estimate } from '../../../shared/resources'
import { installed, useModels, Requirements, bytes } from './Models'

type Routes = Record<Role, Route>
function readRoute(role: Role): Route {
  try {
    const saved = JSON.parse(localStorage.getItem('route.' + role) ?? 'null')
    if (
      saved?.provider === 'builtin' &&
      role === 'review' &&
      models.some((m) => m.id === saved.model)
    )
      return { ...initialRoute(), model: saved.model }
    if (
      saved &&
      providers.includes(saved.provider) &&
      endpoint(saved) &&
      typeof saved.model === 'string' &&
      saved.model.trim()
    )
      return {
        provider: saved.provider,
        model: saved.model,
        address: saved.address ?? '',
        vision: typeof saved.vision === 'boolean' ? saved.vision : undefined,
      }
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
  status?: Status
  separate: boolean
  setSeparate: (on: boolean) => void
  chatEnabled: boolean
  reviewEnabled: boolean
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
  const status = useModels()
  const [saved, setRoutes] = useState<Routes>(() => ({
    chat: readRoute('chat'),
    review: readRoute('review'),
  }))
  // Older profiles saved each route independently. Preserve any intentional difference.
  const [separate, split] = useState(() =>
    localStorage.separateReview === undefined
      ? JSON.stringify(saved.chat) !== JSON.stringify(saved.review)
      : localStorage.separateReview === 'true',
  )
  const routes = separate ? saved : { chat: saved.chat, review: saved.chat }
  const chatEnabled = !!(status?.enabled && status.chatEnabled)
  const reviewEnabled = !!(status?.enabled && status.reviewEnabled)
  function setSeparate(on: boolean) {
    if (on && !localStorage.getItem('route.review')) save('review', saved.chat)
    localStorage.separateReview = String(on)
    split(on)
  }
  const [permission, show] = useState<Permission>()
  const dialog = useRef<HTMLDialogElement>(null)
  const a = t.providers
  function save(role: Role, route: Route) {
    localStorage.separateReview = String(separate)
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
    <Context.Provider
      value={{
        routes,
        separate,
        setSeparate,
        status,
        chatEnabled,
        reviewEnabled,
        save,
        confirm,
        configure,
      }}
    >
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

type ConnectionProps = { role: Role; t: Strings; status: Status; start?: () => void }

function Switch({
  id,
  label,
  hint,
  checked,
  change,
  disabled = false,
}: {
  id: string
  label: string
  hint?: string
  checked: boolean
  change: (on: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="setting ai-switch">
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => change(e.target.checked)}
      />
    </label>
  )
}

function Features({
  t,
  status: s,
  review,
  children,
}: {
  t: Strings
  status: Status
  review: Route
  children?: ReactNode
}) {
  const a = t.ai
  const configured = !children || review.provider !== 'builtin' || !!(review.model || s.active)
  return (
    <div className="ai-features">
      <Switch
        id="ai-chat"
        label={a.assistant}
        hint={a.chatHint}
        checked={s.chatEnabled}
        change={(v) => window.studio.aiPreference('chatEnabled', v)}
      />
      {children && (
        <details className="instruction-options">
          <summary>{t.chatInstruction}</summary>
          {children}
        </details>
      )}
      <Switch
        id="ai-review"
        label={a.reviewSwitch}
        hint={a.reviewHint}
        checked={s.reviewEnabled}
        change={(v) => window.studio.aiPreference('reviewEnabled', v)}
      />
      {s.reviewEnabled &&
        configured &&
        (review.vision === false ? (
          <p role="alert">{a.needVision}</p>
        ) : external(review) ? (
          <p>{t.providers.cloudReview}</p>
        ) : (
          <label className="auto-review">
            <input
              type="checkbox"
              checked={s.autoReview}
              onChange={(e) => window.studio.aiPreference('autoReview', e.target.checked)}
            />
            {a.autoReview}
          </label>
        ))}
    </div>
  )
}

export function WelcomeAI({ t, close }: { t: Strings; close: () => void }) {
  const { status: s } = useProviders()
  const [choice, setChoice] = useState<boolean>()
  if (!s) return <p role="status">{t.providers.checking}</p>
  const suggested = !!(s.runtime && (s.active || s.recommended))
  const on = choice ?? suggested
  async function finish() {
    await window.studio.aiPreference('enabled', on)
    close()
  }
  return (
    <div className="providers welcome-ai">
      <Switch
        id="welcome-enabled"
        label={t.ai.title}
        hint={on ? t.ai.why : !suggested && choice === undefined ? t.ai.noFit : t.ai.disabledHint}
        checked={on}
        change={setChoice}
      />
      {on ? (
        <Connection t={t} status={s} role="chat" start={finish} />
      ) : (
        <button className="primary" onClick={finish}>
          {t.ai.begin}
        </button>
      )}
    </div>
  )
}

export function ProviderEditor({
  t,
  openModels,
  children,
  focusReview,
}: {
  t: Strings
  openModels: () => void
  children: ReactNode
  focusReview: boolean
}) {
  const { routes, separate, setSeparate, status: s } = useProviders()
  const a = t.ai
  if (!s) return <p role="status">{t.providers.checking}</p>
  return (
    <div className="providers">
      <Switch
        id="ai-enabled"
        label={a.enable}
        checked={s.enabled}
        change={(v) => window.studio.aiPreference('enabled', v)}
        hint={s.enabled ? undefined : a.disabledHint}
      />
      {s.error && <p role="alert">{a[s.error]}</p>}
      {s.enabled && <Connection t={t} status={s} role="chat" />}
      <button className="chip open-models" onClick={openModels}>
        <Settings2 />
        {a.manager}
      </button>
      {s.enabled && (
        <>
          <Features t={t} status={s} review={routes.review}>
            {children}
          </Features>
          <details
            className="advanced-ai"
            open={separate || focusReview || routes.review.vision === false || undefined}
          >
            <summary>{a.advanced}</summary>
            <label className="separate-review">
              <input
                id="separate-review"
                type="checkbox"
                checked={separate}
                onChange={(e) => setSeparate(e.target.checked)}
              />
              {a.separate}
            </label>
            {separate && (
              <div className="providers review-provider">
                <Connection role="review" status={s} t={t} />
              </div>
            )}
          </details>
        </>
      )}
    </div>
  )
}

function localModelHint(status: Status, t: Strings, id: string) {
  if (!status.runtime) return t.ai.noEngine
  const selected = models.find((m) => m.id === id)
  if (selected) return selected.name + ' · ' + t.providers.localReady
  if (status.progress) return t.ai[status.progress.phase] + '…'
  if (status.error) return t.ai[status.error]
  return models.some((m) => installed(m, status))
    ? t.providers.localChoose
    : t.providers.localDownload
}

function Connection({ role, t, start, status }: ConnectionProps) {
  const a = t.providers
  const { routes, save } = useProviders()
  const saved = routes[role]
  const [route, edit] = useState(saved)
  const [choice, choose] = useState('')
  const firstId = choice || status.active || status.recommended || models.at(-1)!.id
  const firstModel = models.find((m) => m.id === firstId)!
  const fit = estimate(firstModel, status)
  const prefix = role === 'review' ? 'review-' : ''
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
        save(role, {
          ...route,
          model: model.trim(),
          address: address.trim(),
          vision:
            known?.vision ??
            (model === saved.model && provider === saved.provider && address === saved.address
              ? saved.vision
              : undefined),
        })
        if (start) start()
        notify(a.saved)
      } else if (result.models) {
        const items = result.models
        const supported = items.filter((m) => m.vision !== false)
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
  const connection = useRef<{ provider: Provider; address: string }>(null)
  useEffect(() => {
    // Returning from the model page reconnects effects. Only a changed endpoint
    // should clear the form, including a key the user has not saved yet.
    const same = connection.current?.provider === provider && connection.current.address === address
    if (!same) {
      connection.current = { provider, address }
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
    }
    if (!builtin && endpoint(route) && (!same || busy)) void run('status')
    return () => {
      request.current++
    }
  }, [provider, address])
  function change(p: Provider) {
    const previous =
      saved.provider === p ? saved : Object.values(routes).find((r) => r.provider === p)
    edit(p === 'builtin' && role === 'chat' ? initialRoute() : (previous ?? initialRoute(p)))
  }
  function updateModel(value: string) {
    edit({ ...route, model: value, vision: undefined })
    notify('')
    fail('')
  }
  // Saving a key does not contact a cloud service. Only report readiness
  // after a successful model lookup, never just because the key exists.
  const missingKey = !changed && !busy && keyRequired(provider) && !hasKey
  const inactive = lm && known?.loaded === false
  const temporary = error === 'unreachable' || error === 'busyServer' || error === 'networkTimeout'
  const localId = role === 'review' && builtin && model ? model : status.active
  const localModel = models.find((m) => m.id === localId)
  const localReady = !!(status.runtime && localModel && installed(localModel, status))
  function connectionState() {
    if (busy) return 'checking'
    if (temporary) return 'unavailable'
    if (error || invalidModel || needsImage) return 'connectionError'
    if (inactive || (builtin && localId && !localReady)) return 'unavailable'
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
          id={prefix + 'provider-key'}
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
          id={prefix + 'remember-key'}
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
        <select
          id={prefix + 'provider'}
          value={provider}
          onChange={(e) => change(e.target.value as Provider)}
        >
          {providers.map((p) => (
            <option key={p} value={p}>
              {a[p]}
            </option>
          ))}
        </select>
      </label>
      {builtin && start && status.runtime && (
        <section className="first-ai">
          <strong>{a.model}</strong>
          <p>{t.ai.privacy}</p>
          <select
            id="first-model"
            value={firstId}
            onChange={(e) => choose(e.target.value)}
            aria-label={a.model}
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {m.id === status.recommended ? ' · ' + t.ai.recommend : ''}
              </option>
            ))}
          </select>
          <div className="pack-head">
            <span>{fit.bytes ? t.ai.resources.left : t.ai.resources.downloaded}</span>
            {!!fit.bytes && <b>{bytes(fit.bytes, t.ai)}</b>}
          </div>
          <Requirements model={firstModel} s={status} t={t.ai} compact />
        </section>
      )}
      {builtin && !start && models.some((m) => installed(m, status)) && (
        <label className="setting">
          {a.model}
          <select
            className="local-choice"
            value={role === 'review' ? model : status.active}
            disabled={!!status.progress}
            onChange={(e) => {
              if (role === 'review') updateModel(e.target.value)
              else void window.studio.manage('use', e.target.value)
            }}
          >
            {role === 'review' ? (
              <option value="">{t.ai.defaultPack}</option>
            ) : (
              !status.active && (
                <option value="" disabled>
                  {t.ai.pick}
                </option>
              )
            )}
            {models
              .filter((m) => installed(m, status) || m.id === localId)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        </label>
      )}
      {(!start || !builtin || !status.runtime) && (
        <div className="provider-state" data-state={state} role="status">
          <strong>{start && state === 'unsaved' && known ? a.connected : a[state]}</strong>
          {builtin && (
            <p className="local-model-status">
              {localId && !localReady && status.runtime
                ? t.ai.invalidFiles
                : localModelHint(status, t, localId)}
            </p>
          )}
          {builtin && status.loaded === localId && status.device && (
            <p>
              {t.ai.inMemory} · {status.device === 'Vulkan' ? 'GPU' : 'CPU'} {status.gpuName}
            </p>
          )}
          {missingKey && !error && <p>{t.ai.needsKey}</p>}
          {inactive && !needsImage && !error && <p>{t.ai.notLoaded}</p>}
        </div>
      )}
      {!builtin && (
        <>
          {(lm || provider === 'custom') && (
            <label>
              {a.address}
              <input
                id={prefix + 'provider-address'}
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
                id={prefix + 'model-list'}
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
                id={prefix + 'model-id'}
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
      {start && known?.vision === false && status.reviewEnabled && (
        <p role="alert">{a.needsImages}</p>
      )}
      {start && (
        <details className="advanced-ai">
          <summary>{t.ai.advanced}</summary>
          <Features t={t} status={status} review={{ ...route, vision: known?.vision }} />
        </details>
      )}
      {start && builtin && (
        <button
          className="primary start-model"
          disabled={!status.runtime || fit.diskFit === 'low' || !!status.progress}
          onClick={() => {
            save('chat', initialRoute())
            void window.studio.manage(installed(firstModel, status) ? 'use' : 'download', firstId)
            start()
          }}
        >
          {installed(firstModel, status) ? t.ai.begin : t.ai.run}
        </button>
      )}
      {error && <p role="alert">{t.ai[error]}</p>}
      {(!builtin || changed) && (
        <div className="provider-actions">
          {!builtin && <span role="status">{notice || (!changed && model ? model : '')}</span>}
          <button
            className="primary save-provider"
            disabled={
              (!changed && !start) ||
              !!busy ||
              (!builtin &&
                (!endpoint(route) || !model.trim() || needsImage || (lm && !known?.loaded)))
            }
            onClick={() => (builtin ? save(role, route) : run('saveKey'))}
          >
            <Check />
            {start ? t.ai.saveStart : a.apply}
          </button>
        </div>
      )}
    </>
  )
}
