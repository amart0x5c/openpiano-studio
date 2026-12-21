import { useEffect, useState, type RefObject } from 'react'
import { BookmarkPlus, Check, RotateCcw, X } from 'lucide-react'
import { label, pitchLabel, type Lang, type Strings } from '../i18n'
import type { Report } from '../music/performance'
import type { Score } from '../music/score'
import type { Exercise } from '../../../shared/studio'
import { sameExercise } from '../../../shared/exercises'
import './performance.css'

type Props = {
  dialog: RefObject<HTMLDialogElement | null>
  report: Report
  score: Score
  pieceId: string
  exercises: Exercise[]
  saveExercise: (item: Exercise) => Promise<boolean>
  retry: () => void
  lang: Lang
  t: Strings
}

export function PerformanceReport({
  dialog,
  report,
  score,
  pieceId,
  exercises,
  saveExercise,
  retry,
  lang,
  t,
}: Props) {
  const a = t.recital
  const [pending, setPending] = useState<number>()
  const [failed, setFailed] = useState<number>()
  const { correct, missed, extra, mistimed, bars } = report
  const { total, durationErrors, measured, acoustic } = report
  const silent = missed === total && !extra
  const decimal = new Intl.NumberFormat(t.locale, { maximumFractionDigits: 2 })
  function length(ms: number) {
    return ms < 10 ? ms + ' ' + a.ms : decimal.format(ms / 1000) + ' ' + a.seconds
  }
  const playable = new Set(score.notes.map((n) => n.bar))
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [dialog, report])
  return (
    <dialog className="performance-report" ref={dialog} aria-labelledby="performance-title">
      <button className="close" aria-label={t.close} onClick={() => dialog.current?.close()}>
        <X />
      </button>
      <h2 id="performance-title">{a.title}</h2>
      <div className="performance-totals">
        <div>
          <b>
            {correct} / {total}
          </b>
          {a.correct}
        </div>
        <div>
          <b>{mistimed}</b>
          {a.timing}
        </div>
        <div>
          <b>{missed}</b>
          {t.coach.skipped}
        </div>
        <div>
          <b>{extra}</b>
          {a.extra}
        </div>
        <div title={a.duration} data-stat="duration">
          <b>{measured ? durationErrors : '—'}</b>
          {a.duration}
        </div>
      </div>
      <div>
        <p>{silent ? a.silent : !bars.length ? a.perfect : a.help}</p>
        {acoustic && <p>{a.acoustic}</p>}
      </div>
      {!!bars.length && (
        <>
          <h3>{a.review}</h3>
          <div className="performance-bars">
            {bars.map(({ bar, issues }) => {
              const item: Exercise = {
                pieceId,
                first: bar,
                last: bar,
                tempo: score.tempo,
                staff: 0,
              }
              const saved = exercises.some((ex) => sameExercise(ex, item))
              const lines: string[] = []
              const missing: string[] = [],
                extras: string[] = []
              for (const issue of issues) {
                if (issue.kind === 'extra') extras.push(pitchLabel(issue.pitch, lang))
                else {
                  const pitch = label(issue.note, lang) + issue.note.octave
                  if (issue.kind === 'missed') missing.push(pitch)
                  else if ('actual' in issue) {
                    lines.push(
                      pitch +
                        ' · ' +
                        a[issue.kind] +
                        ' (' +
                        length(issue.actual) +
                        ' ' +
                        a.instead +
                        ' ' +
                        length(issue.expected) +
                        ')',
                    )
                  } else lines.push(pitch + ' · ' + a[issue.kind] + ' ' + issue.ms + ' ' + a.ms)
                }
              }
              if (missing.length) lines.push(t.coach.skipped + ' · ' + missing.join(', '))
              if (extras.length) lines.push(a.extra + ' · ' + extras.join(', '))
              return (
                <div className="performance-bar" key={bar}>
                  <div>
                    <strong>
                      {t.bar} {bar}
                    </strong>
                    {lines.map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                    {failed === bar && <p role="alert">{a.failure}</p>}
                  </div>
                  {playable.has(bar) && (
                    <button
                      className="chip"
                      disabled={saved || pending !== undefined}
                      onClick={async () => {
                        setPending(bar)
                        setFailed(undefined)
                        if (!(await saveExercise(item))) setFailed(bar)
                        setPending(undefined)
                      }}
                    >
                      {saved ? <Check /> : <BookmarkPlus />}
                      {saved ? t.saved : t.savePractice}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
      <footer>
        <button className="chip" onClick={() => dialog.current?.close()}>
          {t.close}
        </button>
        <button
          className="primary"
          onClick={() => {
            dialog.current?.close()
            retry()
          }}
        >
          <RotateCcw />
          {a.again}
        </button>
      </footer>
    </dialog>
  )
}
