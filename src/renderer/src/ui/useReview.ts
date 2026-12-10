import { useProviders } from './Providers'
import { external } from '../../../shared/providers'
import { useState, useEffect, useRef, useMemo } from 'react'
import { excerpt, opening } from '../music/context'
import { applyReview, findings, type Finding, type ReviewData } from '../music/review'
import { parsePiece } from '../music/score'
import type { Piece } from '../../../shared/studio'
import type { Strings } from '../i18n'
import { installed } from './Models'
import { models as catalog } from '../../../shared/ai'

const locale = (t: Strings) => t.nativeName
const empty: ReviewData = { complete: false, items: [] }
export function useReview(piece: Piece, id: string, t: Strings, paused: boolean) {
  const { routes, confirm, status: models, reviewEnabled } = useProviders()
  const route = routes.review
  const pack = catalog.find((m) => m.id === route.model)
  const ready =
    reviewEnabled &&
    route.vision !== false &&
    (route.provider === 'builtin'
      ? route.model
        ? !!(pack && models?.runtime && installed(pack, models))
        : !!models?.active
      : !!route.model)
  const remote = external(route)
  const [saved, set] = useState<ReviewData>()
  const [checking, show] = useState(0)
  const [error, fail] = useState('')
  const running = useRef('')
  const attempted = useRef(false)
  // Keep completed pages for a manual retry, without marking a partial pass complete.
  const progress = useRef<{ next: number; items: Finding[] }>({ next: 0, items: [] })
  const available = id !== 'demo' && piece.pages.some((p) => p.image)
  const tempo = saved?.items.find((i) => i.tempo && i.decision === 'accepted')?.tempo
  const corrected = useMemo(
    () =>
      saved?.items.some((i) => i.decision === 'accepted')
        ? applyReview(piece, parsePiece(piece), saved.items)
        : piece,
    [piece, saved],
  )
  useEffect(() => {
    let live = true
    if (available)
      void window.studio
        .reviewLog(id)
        .then((raw) => {
          if (!live) return
          const data = raw ? JSON.parse(raw) : empty
          if (
            !Array.isArray(data.items) ||
            !data.items.every(
              (f: Finding) =>
                f &&
                Number.isInteger(f.bar) &&
                Number.isInteger(f.page) &&
                typeof f.sign === 'string' &&
                typeof f.detail === 'string',
            )
          )
            throw Error('Invalid review data')
          set(data)
        })
        .catch(() => {
          if (live) {
            attempted.current = true
            set(empty)
            fail(t.ai.saveFailed)
          }
        })
    return () => {
      live = false
      if (running.current) void window.studio.stop(running.current)
      running.current = ''
    }
  }, [id, available])
  function persist(data: ReviewData) {
    set(data)
    void window.studio.reviewLog(id, JSON.stringify(data)).catch(() => fail(t.ai.saveFailed))
  }
  function cancel() {
    if (running.current) void window.studio.stop(running.current)
    running.current = ''
    show(0)
  }
  async function check() {
    if (!available || !saved || !ready || running.current) return
    const resume = progress.current
    if (
      remote &&
      !(await confirm(route, piece.pages.slice(resume.next).filter((p) => p.image).length))
    )
      return
    attempted.current = true
    const token = (running.current = crypto.randomUUID())
    fail('')
    try {
      const score = parsePiece(piece)
      const items = [...saved.items.filter((i) => i.decision), ...resume.items]
      for (const [page, p] of piece.pages.entries()) {
        if (!p.image || page < resume.next) continue
        show(page + 1)
        const image = await excerpt(p.image)
        if (running.current !== token) return
        const notes = score.pages[page].notes
        const summary = JSON.stringify({
          page: page + 1,
          firstBar: notes[0]?.bar,
          lastBar: notes.at(-1)?.bar,
          meter: score.meter,
        })
        const reply = await window.studio.ask({
          mode: 'review',
          route,
          confirmed: remote,
          id: token,
          locale: locale(t),
          question: 'Read only printed marks in this image.',
          context: summary,
          image,
        })
        if (running.current !== token) return
        if (reply.error) {
          fail(t.ai[reply.error])
          return
        }
        const checks = findings(reply.text, page, score, t)
        if (page === 0 && !p.xml.includes('<metronome') && !checks.some((i) => i.tempo)) {
          const crop = await opening(p.image, notes)
          if (running.current !== token) return
          if (crop) {
            const tempo = await window.studio.ask({
              mode: 'tempo',
              route,
              confirmed: remote,
              id: token,
              locale: locale(t),
              question: 'Read the quarter-note metronome mark, or return zero.',
              context: 'First staff',
              image: crop,
            })
            if (running.current !== token) return
            if (tempo.error) {
              fail(t.ai[tempo.error])
              return
            }
            if (tempo.text) {
              const value = JSON.parse(tempo.text).bpm
              if (Number.isInteger(value) && value > 0)
                checks.push(
                  ...findings(
                    JSON.stringify({ findings: [{ bar: 1, sign: 'quarter=' + value }] }),
                    page,
                    score,
                    t,
                  ),
                )
            }
          }
        }
        for (const f of checks) {
          if (
            !items.some(
              (i) =>
                i.page === f.page && i.bar === f.bar && (i.sign === f.sign || (i.tempo && f.tempo)),
            )
          )
            items.push(f)
        }
        progress.current = { next: page + 1, items: items.filter((i) => !saved.items.includes(i)) }
      }
      progress.current = { next: 0, items: [] }
      persist({ complete: true, items })
    } catch {
      if (running.current === token) fail(t.ai.checkError)
    } finally {
      if (running.current === token) {
        running.current = ''
        show(0)
      }
    }
  }
  const builtinId = route.provider === 'builtin' ? route.model || models?.active : undefined
  useEffect(() => {
    progress.current = { next: 0, items: [] }
    attempted.current = false
    fail('')
    return cancel
  }, [route, builtinId, reviewEnabled])
  useEffect(() => {
    if (
      saved &&
      !saved.complete &&
      available &&
      !paused &&
      !attempted.current &&
      ready &&
      !remote &&
      models?.autoReview
    )
      void check()
  }, [saved, available, paused, ready, remote, route, builtinId, models?.autoReview])
  useEffect(() => {
    if (models && !models.autoReview) cancel()
  }, [models?.autoReview])

  function decide(index: number, decision: Finding['decision']) {
    if (saved)
      persist({
        ...saved,
        items: saved.items.map((f, i) => (i === index ? { ...f, decision } : f)),
      })
  }
  return {
    available: available && reviewEnabled,
    ready,
    nextPage: progress.current.next,
    corrected,
    tempo,
    saved,
    check,
    cancel,
    checking,
    error,
    decide,
  }
}
export type Review = ReturnType<typeof useReview>
