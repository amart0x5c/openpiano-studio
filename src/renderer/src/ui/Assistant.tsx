import { useProviders } from './Providers'
import { external } from '../../../shared/providers'
import { useState, useEffect, useRef, useMemo } from 'react'
import { Send, X, RotateCcw, ScanEye, MessageCircle, Square, Settings2 } from 'lucide-react'
import { useModels } from './Models'
import { Reply } from './Reply'
import { SignDetails } from './SignDetails'
import { context, excerpt, tieGuide } from '../music/context'
import type { Score } from '../music/score'
import { selectionLabel, type Topic, type Region } from '../music/signs'
import type { Strings, Lang } from '../i18n'
import type { Review } from './useReview'

function Report({ r, t, locate }: { r: Review; t: Strings; locate: (bar: number) => void }) {
  const a = t.ai
  const { configure } = useProviders()
  return (
    <div className="report">
      <div className="pack-head">
        <b>{r.checking ? a.reviewing : r.saved?.complete && !r.error ? a.done : a.reviewTitle}</b>
        {r.checking ? (
          <button title={a.cancel} onClick={r.cancel}>
            <Square />
          </button>
        ) : (
          r.ready && (
            <button className="chip check-scan" disabled={!r.saved} onClick={r.check}>
              {r.nextPage
                ? t.providers.resumePage + ' ' + (r.nextPage + 1)
                : r.saved?.complete
                  ? a.restart
                  : a.review}
            </button>
          )
        )}
      </div>
      {!!r.checking && (
        <span>
          {t.page} {r.checking}
        </span>
      )}
      {!r.ready && !r.saved?.complete && <p>{t.ai.reviewSetupHint}</p>}
      {(!r.ready || r.error) && (
        <button className="chip" onClick={() => configure('review')}>
          {t.providers.settings}
        </button>
      )}
      {r.error && <p role="alert">{r.error}</p>}
      {!r.checking && !r.error && r.saved?.complete && !r.saved.items.length && <p>{a.none}</p>}
      <details className="review-scope">
        <summary>{a.reviewScope}</summary>
        <p>{a.reviewDetails}</p>
        <p>{a.reviewLimits}</p>
      </details>
      {!!r.saved?.items.length && <p>{a.caption}</p>}
      {r.saved?.items.map((item, i) => (
        <div key={i} className="finding">
          <strong>
            {t.page} {item.page + 1} · {t.bar} {item.bar} ·{' '}
            {item.tempo ? '♩ = ' + item.tempo : item.sign}
          </strong>
          <button className="chip locate" onClick={() => locate(item.bar)}>
            {a.jumpTo}
          </button>
          {item.decision === 'dismissed' ? (
            <button disabled={!!r.checking} onClick={() => r.decide(i, undefined)}>
              {a.restore}
            </button>
          ) : (
            <>
              {!item.decision && <p>{item.detail}</p>}
              {item.decision === 'accepted' ? (
                <>
                  <small>
                    {item.auto ? a.automatic : a.changed} {item.auto ? a.proof : ''}
                  </small>
                  <button disabled={!!r.checking} onClick={() => r.decide(i, 'dismissed')}>
                    {a.undo}
                  </button>
                </>
              ) : (
                <>
                  {!!(item.tempo || item.dynamic) && (
                    <button disabled={!!r.checking} onClick={() => r.decide(i, 'accepted')}>
                      {a.apply}
                    </button>
                  )}
                  <button disabled={!!r.checking} onClick={() => r.decide(i, 'dismissed')}>
                    {a.dismiss}
                  </button>
                </>
              )}
            </>
          )}
        </div>
      ))}
    </div>
  )
}
type Props = {
  bpm: number
  locate: (bar: number) => void
  open: boolean
  close: () => void
  review: Review
  title: string
  score: Score
  t: Strings
  lang: Lang
  topic: Topic
}
type Message = { role: 'user' | 'assistant'; content: string }
export function Assistant({
  bpm,
  locate,
  open,
  close,
  review,
  title,
  score,
  t,
  lang,
  topic,
}: Props) {
  const a = t.ai,
    s = useModels()
  const { routes, configure, confirm, chatEnabled } = useProviders()
  const route = routes.chat
  const ready = chatEnabled && (route.provider === 'builtin' ? !!s?.active : !!route.model)
  const [draft, write] = useState('')
  const [history, set] = useState<Message[]>([])
  const [full, whole] = useState(false)
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [showReview, report] = useState(false)
  const result = review.available && (showReview || !chatEnabled)
  const heading = result ? routes.review : route
  useEffect(() => {
    fail('')
    cancel()
  }, [route, chatEnabled])
  const [expanded, expand] = useState<Region>()
  const [crop, preview] = useState<{ region: Region; wider: boolean; url: string }>()
  const pending = useRef('')
  const list = useRef<HTMLDivElement>(null)
  const selected = !!(topic.sign || topic.region || topic.notes.length || topic.signs?.length)
  const key =
    topic.sign?.id ??
    (topic.region
      ? JSON.stringify(topic.region)
      : topic.notes.map((n) => n.id).join() + '|' + (topic.signs?.map((s) => s.id).join() ?? ''))
  const scope = full || !selected ? undefined : topic
  const summary = useMemo(
    () =>
      scope && !scope.sign && (scope.notes.length || scope.signs?.length)
        ? selectionLabel(scope.notes, scope.signs ?? [], t)
        : undefined,
    [key, full, t],
  )
  const suggestedQuestion = scope?.sign ? a.guideAction : a.explain
  const region = scope?.region
  const wider = !!region && region === expanded
  const image = crop && crop.region === region && crop.wider === wider ? crop.url : undefined
  const tie = useMemo(() => {
    if (!open || !scope || !scope.notes.some((n) => n.tieStart || n.tieStop)) return
    return tieGuide(score, scope.notes, lang, t)
  }, [key, full, open, score, lang, t])
  function cancel() {
    if (pending.current) {
      void window.studio.stop(pending.current)
      if (history.at(-1)?.role === 'user') {
        write(history.at(-1)!.content)
        set(history.slice(0, -1))
      }
    }
    pending.current = ''
    wait(false)
  }
  function clear() {
    cancel()
    set([])
    fail('')
  }
  useEffect(() => {
    whole(false)
    report(false)
    expand(undefined)
  }, [key])
  useEffect(() => {
    clear()
    return () => {
      if (pending.current) void window.studio.stop(pending.current)
    }
  }, [key, full, title, wider])
  useEffect(() => {
    let live = true
    preview(undefined)
    if (chatEnabled && open && region)
      void excerpt(score.pages[region.page].image!, region, wider)
        .then((url) => {
          if (live) preview({ region, wider, url })
        })
        .catch(() => {
          if (live) fail(a.modelError)
        })
    return () => {
      live = false
    }
  }, [open, region, score, wider, chatEnabled])
  useEffect(() => {
    const panel = list.current
    if (!panel || !open) return
    // Start a long answer at its first line. Short answers stay next to the question.
    panel.scrollTop = panel.scrollHeight
    const last = panel.lastElementChild
    if (last?.classList.contains('reply')) {
      const top = last.getBoundingClientRect().top - panel.getBoundingClientRect().top
      if (top < 12) panel.scrollTop += top - 12
    }
  }, [open, history, busy, error])
  async function ask(question: string) {
    if (!question.trim() || busy || !ready || (region && !image)) return
    if (external(route) && !(await confirm(route, 0, !!image))) return
    const id = (pending.current = crypto.randomUUID())
    const message: Message = { role: 'user', content: question.trim() }
    write('')
    wait(true)
    fail('')
    set([...history, message])
    try {
      const reply = await window.studio.ask({
        mode: 'chat',
        route,
        confirmed: external(route),
        instruction: localStorage.getItem('instruction') || undefined,
        id,
        question: message.content,
        history,
        context: context(external(route) ? '' : title, score, scope, lang, message.content, bpm, t),
        locale: t.nativeName,
        image: region ? image : undefined,
      })
      if (pending.current !== id) return
      if (reply.error) {
        fail(a[reply.error])
        write(question)
        set(history)
      } else set([...history, message, { role: 'assistant', content: reply.text }])
    } catch {
      if (pending.current === id) {
        fail(a.unknownFailure)
        write(question)
        set(history)
      }
    } finally {
      if (pending.current === id) {
        pending.current = ''
        wait(false)
      }
    }
  }
  if (!open || (!chatEnabled && !result)) return null
  const locked = busy || !ready || !!(region && !image)
  return (
    <aside className="assistant" aria-label={a.assistant}>
      <div className="assistant-head">
        <MessageCircle />
        <strong>{chatEnabled ? a.assistant : a.reviewSwitch}</strong>
        {heading.provider === 'builtin' && s?.device && (
          <span className="device-badge" title={[s.device, s.gpuName].filter(Boolean).join(' · ')}>
            {s.device === 'Vulkan' ? 'GPU' : 'CPU'}
          </span>
        )}
        {!result && (
          <button title={a.new} onClick={clear}>
            <RotateCcw />
          </button>
        )}
        <button title={t.close} onClick={close}>
          <X />
        </button>
      </div>
      {chatEnabled && (
        <div className="scope">
          <button
            aria-pressed={!scope && !result}
            onClick={() => {
              whole(true)
              report(false)
            }}
          >
            {a.whole}
          </button>
          {selected && (
            <button
              aria-pressed={!!scope && !result}
              onClick={() => {
                whole(false)
                report(false)
              }}
            >
              {a.selection}
            </button>
          )}
          {review.available && (
            <button title={a.reviewTitle} aria-pressed={result} onClick={() => report(true)}>
              <ScanEye />
              {a.see}
              {review.saved?.items.length ? ' · ' + review.saved.items.length : ''}
            </button>
          )}
        </div>
      )}
      {heading.provider !== 'builtin' && (
        <button
          className="provider-line"
          title={t.providers.settings}
          onClick={() => configure(result ? 'review' : 'chat')}
        >
          {t.providers[heading.provider]} · {heading.model}
        </button>
      )}
      <div className="messages" ref={list} aria-live="polite">
        {result ? (
          <Report t={t} r={review} locate={locate} />
        ) : (
          <>
            {scope?.sign && (!tie || scope.sign.kind !== 'tie') && (
              <div className="gloss">
                <SignDetails sign={scope.sign} t={t} />
              </div>
            )}
            {tie && (
              <div className="gloss tie-guide">
                <strong>
                  {t.guide.tie[0]} · {t.bar} {tie.fromBar}
                  {tie.toBar !== tie.fromBar && '–' + tie.toBar}
                </strong>
                <p>{tie.action}</p>
              </div>
            )}
            {region && (
              <div className="crop">
                {image && <img src={image} alt={t.signs.area} />}
                <label>
                  <input
                    type="checkbox"
                    checked={wider}
                    disabled={busy}
                    onChange={(e) => expand(e.target.checked ? region : undefined)}
                  />
                  {a.wider}
                </label>
              </div>
            )}
            {summary && (
              <strong className="selection-summary">
                {summary.bars} · {summary.label}
              </strong>
            )}
            {!ready ? (
              <>
                <p>{s?.progress ? a[s.progress.phase] : a.notReady}</p>
                <button className="chip" onClick={() => configure('chat')}>
                  <Settings2 />
                  {t.providers.settings}
                </button>
              </>
            ) : (
              !history.length && (
                <>
                  <p>{scope?.sign ? a.signHint : scope ? a.passageHint : a.empty}</p>
                  {scope && (
                    <button
                      className="chip explain"
                      disabled={locked}
                      onClick={() => ask(suggestedQuestion)}
                    >
                      {suggestedQuestion}
                    </button>
                  )}
                </>
              )
            )}
            {history.map((m, i) =>
              m.role === 'assistant' ? (
                <Reply key={i} text={m.content} />
              ) : (
                <p className="user" key={i}>
                  {m.content}
                </p>
              ),
            )}
            {busy && <p role="status">{a.answering}</p>}
            {error && (
              <>
                <p role="alert">{error}</p>
                {external(route) && <p>{t.providers.billing}</p>}
                <button
                  className="chip"
                  disabled={locked || !draft.trim()}
                  onClick={() => ask(draft)}
                >
                  {t.providers.retry}
                </button>
                <button className="chip" onClick={() => configure('chat')}>
                  {t.providers.settings}
                </button>
              </>
            )}
          </>
        )}
      </div>
      {!result && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void ask(draft)
          }}
        >
          <textarea
            readOnly={busy}
            value={draft}
            maxLength={2200}
            onChange={(e) => write(e.target.value)}
            placeholder={a.ask}
            aria-label={a.ask}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                if (!locked) void ask(draft)
              }
            }}
          />
          {busy ? (
            <button type="button" title={a.cancel} onClick={cancel}>
              <Square />
            </button>
          ) : (
            <button className="primary" title={a.send} disabled={locked || !draft.trim()}>
              <Send />
            </button>
          )}
        </form>
      )}
    </aside>
  )
}
