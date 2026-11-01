import { useState, useEffect, useRef, useMemo } from 'react'
import { excerpt, opening } from '../music/context'
import { applyReview, findings, type Finding, type ReviewData } from '../music/review'
import { parsePiece } from '../music/score'
import type { Piece } from '../../../shared/studio'
import type { Strings } from '../i18n'
import { useModels } from './Models'

const locale = (t: Strings) => t.nativeName
const empty: ReviewData = { complete: false, items: [] }
export function useReview(piece: Piece, id: string, t: Strings, paused: boolean) {
  const models = useModels()
  const [saved, set] = useState<ReviewData>()
  const [checking, show] = useState(0)
  const [error, fail] = useState('')
  const running = useRef('')
  const attempted = useRef(false)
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
    if (!available || !saved || !models?.active || running.current) return
    attempted.current = true
    const token = (running.current = crypto.randomUUID())
    fail('')
    try {
      const score = parsePiece(piece)
      const items = saved.items.filter((i) => i.decision)
      for (const [page, p] of piece.pages.entries()) {
        if (!p.image) continue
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
              id: token,
              locale: locale(t),
              question: 'Read the quarter-note metronome mark, or return zero.',
              context: 'First staff',
              image: crop,
            })
            if (running.current !== token) return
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
      }
      persist({ complete: true, items })
    } catch {
      fail(t.ai.checkError)
    } finally {
      if (running.current === token) {
        running.current = ''
        show(0)
      }
    }
  }
  useEffect(() => {
    if (
      saved &&
      !saved.complete &&
      available &&
      !paused &&
      !attempted.current &&
      models?.active &&
      models.autoReview
    )
      void check()
  }, [saved, available, paused, models?.active, models?.autoReview])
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
  return { available, corrected, tempo, saved, check, cancel, checking, error, decide }
}
export type Review = ReturnType<typeof useReview>
