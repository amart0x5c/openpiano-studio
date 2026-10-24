import { Bookmark, ChevronRight, ChartNoAxesColumn, Clock3, LibraryBig, X } from 'lucide-react'
import type { Entry, Exercise, Journal } from '../../../shared/studio'
import type { Lang, Strings } from '../i18n'

type Props = {
  entries: Entry[]
  journal: Journal
  t: Strings
  lang: Lang
  section: 'progress' | 'exercises'
  open: (id: string, exercise?: Exercise) => void
  remove: (item: Exercise) => void
  resume: () => void
}

function duration(seconds: number) {
  const total = Math.round(seconds)
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
}
export function Activity({ entries, journal, t, lang, section, open, remove, resume }: Props) {
  const title = (id: string) =>
    id === 'demo' ? t.demo : (entries.find((e) => e.id === id)?.title ?? t.noScore)
  const rows = Object.entries(journal.playback).sort((a, b) => b[1].date - a[1].date)
  return (
    <main className="page-content activity">
      <div className="page-heading">
        <h1>{t[section]}</h1>
        <button className="chip" onClick={resume}>
          {t.session}
          <ChevronRight />
        </button>
      </div>
      {section === 'exercises' ? (
        <>
          <p>{t.exerciseIntro}</p>
          {!journal.exercises.length && (
            <button className="empty-action" onClick={resume}>
              <Bookmark />
              {t.saveRange}
              <ChevronRight />
            </button>
          )}
          {journal.exercises.map((ex, i) => (
            <div className="activity-row" key={i}>
              <button onClick={() => open(ex.pieceId, ex)}>
                <Bookmark />
                <div>
                  {title(ex.pieceId)}
                  <small>
                    {t.bar} {ex.first}–{ex.last} · {t.hands[ex.staff]} · {ex.tempo} BPM
                  </small>
                </div>
                <ChevronRight />
              </button>
              <button title={t.removeExercise} onClick={() => remove(ex)}>
                <X />
              </button>
            </div>
          ))}
        </>
      ) : (
        <>
          <p>{t.progressIntro}</p>
          <div className="stats">
            <div className="card">
              <Clock3 />
              {t.timePlayed}
              <strong>{duration(rows.reduce((s, [, item]) => s + item.seconds, 0))}</strong>
            </div>
            <div className="card">
              <LibraryBig />
              {t.countPieces}
              <strong>{rows.length}</strong>
            </div>
            <div className="card">
              <Bookmark />
              {t.exercises}
              <strong>{journal.exercises.length}</strong>
            </div>
          </div>
          <h2>{t.recent}</h2>
          {!rows.length && <p>{t.noActivity}</p>}
          {rows.map(([id, a]) => (
            <div className="activity-row" key={id}>
              <button onClick={() => open(id)}>
                <ChartNoAxesColumn />
                <div>
                  {title(id)}
                  <small>
                    {new Date(a.date).toLocaleDateString(lang)} · {t.lastBarPlayed} {a.bar}
                  </small>
                </div>
                <span>{duration(a.seconds)}</span>
                <ChevronRight />
              </button>
            </div>
          ))}
        </>
      )}
    </main>
  )
}
