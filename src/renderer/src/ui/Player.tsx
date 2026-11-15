import { MidiBadge } from './Midi'
import { useSession, type LastSession } from './session'
import { useReview } from './useReview'
import { MessageCircle } from 'lucide-react'
import { useEffect, useMemo, useState, useRef, type CSSProperties } from 'react'
import {
  Pause,
  Play,
  SkipBack,
  StepBack,
  StepForward,
  BookmarkPlus,
  Check,
  Repeat,
  Minus,
  Plus,
  Volume2,
  VolumeX,
  Metronome,
  X,
  Piano,
  Music2,
  Image,
  Columns2,
  Maximize,
  Minimize,
  AudioLines,
  MousePointer2,
} from 'lucide-react'
import { makeCursor } from '../music/cursor'
import type { Preferences, Configure } from './Settings'
import type { Mode } from '../main'
import type { Piece, Exercise, StaffChoice } from '../../../shared/studio'
import { label, type Strings, type Lang } from '../i18n'
import { selectionSpan, parsePiece, type Note } from '../music/score'
import { selectionLabel, type Sign } from '../music/signs'
import { perform, previewNotes } from '../music/sound'
import { Keyboard } from './Keyboard'
import { ScoreView, type View } from './ScoreView'
import demoPoints from '../music/demo-points.json'

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}
function fill(p: number) {
  return { '--fill': p * 100 + '%' } as CSSProperties
}

const idle: Note[] = []
const noSigns: Sign[] = []
type Props = {
  restored?: LastSession
  title: string
  pieceId: string
  prefs: Preferences
  configure: Configure
  mode: Mode
  onPractice?: () => void
  exercise?: Exercise
  saveExercise: (item: Exercise) => Promise<boolean>
  onError: () => void
  piece: Piece
  demo: boolean
  t: Strings
  lang: Lang
  focus: boolean
  onFocus: () => void
  paused: boolean
}
export function Player({
  restored,
  title,
  piece,
  demo,
  t,
  lang,
  focus,
  onFocus,
  paused,
  pieceId,
  prefs,
  configure,
  mode,
  onPractice,
  exercise,
  saveExercise,
  onError,
}: Props) {
  const [chat, onChat] = useState(false)
  const review = useReview(piece, pieceId, t, paused)
  const score = useMemo(() => {
    const s = parsePiece(review.corrected)
    if (demo)
      s.pages[0].notes.forEach((n, i) => {
        n.point = demoPoints[i] as [number, number]
      })
    return s
  }, [review.corrected, demo])
  const training = mode === 'train'
  const performing = mode === 'perform'
  const { labels: show, keys, volume, metronome: click } = prefs
  const [first, setFirst] = useState(exercise?.first ?? 1)
  const [last, setLast] = useState(exercise?.last ?? score.bars.length)
  const [staff, setStaff] = useState<StaffChoice>(exercise?.staff ?? 0)
  const [saved, setSaved] = useState(false)
  const [beat, setBeat] = useState(() => {
    if (!exercise) return restored && restored.beat < score.duration ? restored.beat : 0
    const begin = score.bars[first - 1]?.start ?? 0
    const note = score.notes.find(
      (n) => n.start + n.length > begin && n.bar <= last && (!staff || n.staff === staff),
    )
    return Math.max(begin, note?.start ?? begin)
  })
  const [playing, setPlaying] = useState(false)
  const [bpm, setBpm] = useState(exercise?.tempo ?? score.tempo)
  useEffect(() => {
    if (!exercise) setBpm(score.tempo)
  }, [score.tempo])
  const formatNumber = useMemo(() => new Intl.NumberFormat(t.locale).format, [t])
  const [speed, setSpeed] = useState(1)
  const playbackBpm = bpm * speed
  const tempo = useRef(playbackBpm)
  tempo.current = playbackBpm
  const hasImages = piece.pages.every((p) => p.image)
  const [zoom, setZoom] = useState(restored?.zoom ?? 100)
  const [view, setView] = useState<View>(hasImages && restored ? restored.view : 'score')
  const [{ notes: selected, signs }, setSelection] = useState<{ notes: Note[]; signs: Sign[] }>({
    notes: idle,
    signs: noSigns,
  })
  const hasSelection = !!(selected.length || signs.length)
  function clearSelection() {
    setSelection({ notes: idle, signs: noSigns })
    setOnly(false)
  }
  useEffect(clearSelection, [score])
  const summary = useMemo(() => selectionLabel(selected, signs, t), [selected, signs, t])
  const restSigns = useMemo(() => signs.filter((s) => s.rest), [signs])
  const rests = useMemo(() => restSigns.map((s) => s.rest!), [restSigns])
  const [only, setOnly] = useState(false)
  const [studyLoop, setStudyLoop] = useState(false)
  const [trainLoop, setTrainLoop] = useState(true)
  const loop = training ? trainLoop : !performing && studyLoop
  const [showVolume, setShowVolume] = useState(false)
  const [positioned, setPositioned] = useState(!!exercise)
  const anchor = useRef(0)
  const pos = useRef(beat)
  const viewport = useSession(prefs.reopenLast, pieceId, view, zoom, pos, restored)
  const finished = useRef(false)
  const [min, max] = useMemo(
    () => score.notes.reduce(([a, b], n) => [Math.min(a, n.midi), Math.max(b, n.midi)], [60, 60]),
    [score],
  )
  const span = useMemo(() => selectionSpan(selected, rests), [selected, rests])
  const passage = useMemo(() => {
    const a = score.bars[first - 1],
      b = score.bars[last - 1]
    return a && b ? { start: a.start, end: b.start + b.length } : null
  }, [first, last, score])
  const range = performing
    ? null
    : training
      ? passage
      : selected.length > 1 || signs.length > 0 || only || loop
        ? span
        : null
  const notes = useMemo(() => {
    if (training && staff) return score.notes.filter((n) => n.staff === staff)
    if (mode === 'study' && only && (selected.length || rests.length)) return selected
    return score.notes
  }, [mode, training, staff, only, selected, rests, score])
  const now = score.bars.find((b) => b.start + b.length > beat + 1e-7) ?? score.bars.at(-1)!
  const cursor = useMemo(() => makeCursor(notes, rests), [notes, rests])
  const playable = useMemo(
    () =>
      !range ||
      rests.length > 0 ||
      notes.some((n) => n.start < range.end && n.start + n.length > range.start),
    [range, notes, rests],
  )
  const [audition, setAudition] = useState(idle)
  const stopPreview = useRef<() => void>(undefined)
  function cancelPreview() {
    stopPreview.current?.()
    stopPreview.current = undefined
    setAudition(idle)
  }
  useEffect(() => {
    if (paused) cancelPreview()
    return () => stopPreview.current?.()
  }, [paused])
  const active = audition.length ? audition : playing || positioned ? cursor.sounding(beat) : idle
  const currentRests =
    (playing || positioned) && restSigns.length
      ? restSigns.filter(
          ({ rest }) => rest!.start <= beat + 1e-7 && rest!.start + rest!.length > beat + 1e-7,
        )
      : noSigns
  const prev = cursor.step(beat, -1),
    next = cursor.step(beat, 1)

  function seek(b: number) {
    finished.current = false
    pos.current = b
    setBeat(b)
  }
  function freeze() {
    setPlaying(false)
    setPositioned(true)
    const point = cursor.pause(pos.current)
    if (point) seek(Math.max(range?.start ?? 0, point.at))
  }
  function move(at: number) {
    cancelPreview()
    setPlaying(false)
    setPositioned(true)
    if (!range && hasSelection) clearSelection()
    if (range && (at < range.start || at >= range.end)) {
      clearSelection()
      if (training) {
        setFirst(1)
        setLast(score.bars.length)
      }
    }
    seek(at)
  }
  function restart() {
    const begin = range?.start ?? 0
    const note = cursor.starts.find((e) => e.at >= begin && e.at < (range?.end ?? score.duration))
    move(cursor.sounding(begin).length ? begin : (note?.at ?? begin))
  }
  function practiceBars(from: number, to: number, hand = staff) {
    setPlaying(false)
    clearSelection()
    setStaff(hand)
    setFirst(from)
    setLast(to)
    const begin = score.bars[from - 1].start
    const n = score.notes.find(
      (n) => n.start + n.length > begin && n.bar <= to && (!hand || n.staff === hand),
    )
    seek(Math.max(begin, n?.start ?? begin))
    setPositioned(true)
  }
  function pick(items: Note[], extend = false, pickedSigns: Sign[] = noSigns) {
    cancelPreview()
    if (!items.length && !pickedSigns.length) {
      if (playing) freeze()
      clearSelection()
      return
    }
    setPlaying(false)
    let chosen = items
    if (items.length && extend && selected.length) {
      const a = items[0].start
      chosen = score.notes.filter(
        (n) => n.start >= Math.min(anchor.current, a) && n.start <= Math.max(anchor.current, a),
      )
    } else if (items.length) anchor.current = items[0].start
    if (
      training &&
      chosen.length &&
      (chosen.length > 1 || chosen[0].bar < first || chosen[0].bar > last)
    ) {
      practiceBars(chosen[0].bar, chosen.at(-1)!.bar)
    }
    setPositioned(false)
    setSelection({ notes: chosen, signs: pickedSigns })
    const firstRest = pickedSigns.find((s) => s.rest)?.rest
    // Do not fill a selected voice's pauses with notes from another staff.
    setOnly(!!firstRest)
    const begin = Math.min(chosen[0]?.start ?? Infinity, firstRest?.start ?? Infinity)
    if (Number.isFinite(begin)) seek(begin)
    if (chosen.length === 1 && !pickedSigns.length)
      stopPreview.current = previewNotes(score, chosen, playbackBpm)
  }
  function hearTogether() {
    if (!selected.length) return
    if (playing) freeze()
    cancelPreview()
    const chord = score.notes.filter((n) => Math.abs(n.start - selected[0].start) < 1e-7)
    stopPreview.current = previewNotes(score, chord, playbackBpm, setAudition)
  }
  function start() {
    cancelPreview()
    if (playing) {
      freeze()
      return
    }
    if (!playable) return
    if (!range && hasSelection) clearSelection()
    const begin = range?.start ?? 0
    if (
      finished.current ||
      pos.current < begin ||
      pos.current >= (range?.end ?? score.duration) - 1e-7
    )
      seek(begin)
    setPlaying(true)
    setPositioned(true)
  }
  const lastMode = useRef(mode)
  useEffect(() => {
    if (lastMode.current === mode) return
    if (playing) freeze()
    lastMode.current = mode
    if (training && selected.length) {
      practiceBars(selected[0].bar, selected.at(-1)!.bar, 0)
      setTrainLoop(true)
    } else if (training && passage && (beat < passage.start || beat >= passage.end)) {
      practiceBars(1, score.bars.length)
    }
    if (performing) {
      clearSelection()
      setPositioned(true)
    }
  }, [mode])
  useEffect(() => {
    if (paused && playing) freeze()
  }, [paused])
  useEffect(() => setSaved(false), [first, last, staff, bpm])
  useEffect(() => {
    if (!playing || paused) return
    if (range && (pos.current >= range.end || pos.current < range.start)) seek(range.start)
    return perform(
      { score, notes, start: pos.current, tempo: () => tempo.current, click, range, loop },
      seek,
      () => {
        setPlaying(false)
        setPositioned(true)
        seek(
          Math.max(range?.start ?? 0, cursor.pause((range?.end ?? score.duration) - 1e-6)?.at ?? 0),
        )
        finished.current = true
      },
    )
  }, [playing, paused, score, notes, loop, click, range, cursor])
  const lastBar = useRef(now.number)
  lastBar.current = now.number
  useEffect(() => {
    if (!playing || paused) return
    let previous = performance.now()
    function checkpoint() {
      const timestamp = performance.now(),
        seconds = (timestamp - previous) / 1000
      previous = timestamp
      if (seconds > 0) void window.studio.record(pieceId, seconds, lastBar.current).catch(onError)
    }
    const timer = window.setInterval(checkpoint, 15000)
    window.addEventListener('pagehide', checkpoint)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pagehide', checkpoint)
      checkpoint()
    }
  }, [playing, paused, pieceId])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.closest('.assistant'))
      )
        return
      if (paused || e.altKey || e.metaKey || e.ctrlKey || e.target instanceof HTMLSelectElement)
        return
      if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return
      if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) start()
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (e.target instanceof HTMLInputElement && !e.target.closest('.track')) return
        e.preventDefault()
        const event = e.key === 'ArrowLeft' ? prev : next
        if (event) move(event.at)
      }
      if (e.key === 'Escape') {
        if (showVolume) setShowVolume(false)
        else if (hasSelection) pick([])
        else if (focus) onFocus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const single = selected.length === 1 && !signs.length ? selected[0] : undefined
  const visibleNotes =
    audition.length || playing || positioned
      ? active
      : single
        ? [single]
        : selected.filter((n) => n.start === span?.start)
  return (
    <main className={'workspace ' + (focus ? 'focus' : '')}>
      <div className="tools">
        <div className="piece-title">
          <h1 title={demo ? t.demo : title}>{demo ? t.demo : title}</h1>
          <span>
            {score.bars.length} {t.bars} <i /> {score.meter}
          </span>
        </div>
        {hasImages && (
          <div className="segmented">
            {(
              [
                ['score', Music2],
                ['source', Image],
                ['both', Columns2],
              ] as const
            ).map(([id, Icon]) => (
              <button key={id} title={t[id]} aria-pressed={view === id} onClick={() => setView(id)}>
                <Icon />
                {t[id]}
              </button>
            ))}
          </div>
        )}
        <div className="controls">
          <button
            className="assistant-toggle"
            aria-pressed={chat}
            title={t.ai.assistant}
            onClick={() => onChat(!chat)}
          >
            <MessageCircle />
            <span>{t.ai.assistant}</span>
            {!!review.checking && <i className="busy-dot" />}
            {!!review.saved?.items.some((i) => i.decision !== 'dismissed') && (
              <b>{review.saved.items.filter((i) => i.decision !== 'dismissed').length}</b>
            )}
          </button>
          <button
            className="name-toggle"
            title={t.showNames}
            aria-pressed={show && !performing}
            disabled={performing}
            onClick={() => configure({ labels: !show })}
          >
            Aa<span>{t.names}</span>
          </button>
          <i />
          <button title={t.zoomOut} disabled={zoom <= 60} onClick={() => setZoom(zoom - 10)}>
            <Minus />
          </button>
          <button className="zoom" title={t.resetZoom} onClick={() => setZoom(100)}>
            {zoom}%
          </button>
          <button title={t.zoomIn} disabled={zoom >= 220} onClick={() => setZoom(zoom + 10)}>
            <Plus />
          </button>
          <i />
          <button title={t.focus} onClick={onFocus}>
            {focus ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      {training && !focus && (
        <div className="training">
          <label>
            {t.firstBar}
            <select
              id="bar-from"
              value={first}
              onChange={(e) => practiceBars(+e.target.value, Math.max(last, +e.target.value))}
            >
              {score.bars.map((b) => (
                <option key={b.number}>{b.number}</option>
              ))}
            </select>
          </label>
          <label>
            {t.lastBar}
            <select
              id="bar-to"
              value={last}
              onChange={(e) => practiceBars(Math.min(first, +e.target.value), +e.target.value)}
            >
              {score.bars.map((b) => (
                <option key={b.number}>{b.number}</option>
              ))}
            </select>
          </label>
          <select
            id="staff-choice"
            aria-label={t.train}
            value={staff}
            onChange={(e) => practiceBars(first, last, Number(e.target.value) as StaffChoice)}
          >
            {t.hands.map((name, i) => (
              <option key={i} value={i}>
                {name}
              </option>
            ))}
          </select>
          <button className="reset-bars" onClick={() => practiceBars(1, score.bars.length)}>
            {t.resetRange}
          </button>
          <button
            className="save-passage"
            disabled={!playable || saved}
            onClick={async () => {
              if (await saveExercise({ pieceId, first, last, tempo: bpm, staff })) setSaved(true)
            }}
          >
            {saved ? <Check /> : <BookmarkPlus />}
            {saved ? t.saved : t.savePractice}
          </button>
        </div>
      )}
      <ScoreView
        bpm={playbackBpm}
        viewport={viewport}
        setZoom={setZoom}
        {...{ score, zoom, view, lang, playing, active, selected, signs, currentRests, t, demo }}
        chat={chat}
        onChat={onChat}
        review={review}
        title={demo ? t.demo : title}
        names={show && !performing ? lang : null}
        onPick={pick}
      />
      <div className="context">
        {!playable ? (
          <span className="unavailable">{t.noStaff}</span>
        ) : hasSelection ? (
          <div className="selection">
            <b>{single ? label(single, lang) + single.octave : summary.label}</b>
            <span>{summary.bars}</span>
            {mode === 'study' && span && selected.length > 0 && (
              <button
                className="chip"
                aria-pressed={only}
                onClick={() => {
                  cancelPreview()
                  setOnly(!only)
                  seek(span.start)
                }}
              >
                {t.only}
              </button>
            )}
            {mode === 'study' && selected.length > 0 && !focus && (
              <button
                className="chip practice-selection"
                disabled={!onPractice}
                title={onPractice ? t.saveRange : t.unavailable}
                onClick={onPractice}
              >
                <BookmarkPlus />
                {t.train}
              </button>
            )}
            {selected.length > 0 && (
              <button className="chip hear-together" onClick={hearTogether}>
                <AudioLines />
                {t.together}
              </button>
            )}
            <button onClick={() => pick([])} title={t.clear}>
              <X />
            </button>
          </div>
        ) : (
          <span className="hint">
            <MousePointer2 />
            {performing ? t.performanceHint : view === 'source' ? t.sourceHint : t.instruction}
          </span>
        )}
        <MidiBadge t={t} />
        <div className="legend">
          <span>
            <b />
            {t.upper}
          </span>
          <span>
            <b />
            {t.lower}
          </span>
        </div>
      </div>
      <div className="deck">
        <div className="transport">
          <button className="restart" title={t.restart} onClick={restart}>
            <SkipBack fill="currentColor" />
          </button>
          <button
            className="previous-event"
            title={t.previousEvent}
            disabled={!prev}
            onClick={() => move(prev.at)}
          >
            <StepBack fill="currentColor" />
          </button>
          <button
            title={playing ? t.pause : t.play}
            className="play"
            disabled={!playable}
            onClick={start}
          >
            {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <button
            className="next-event"
            title={t.nextEvent}
            disabled={!next}
            onClick={() => move(next.at)}
          >
            <StepForward fill="currentColor" />
          </button>
          <button
            className="loop"
            disabled={performing}
            title={t.loop}
            aria-pressed={loop}
            onClick={() => (training ? setTrainLoop(!trainLoop) : setStudyLoop(!studyLoop))}
          >
            <Repeat />
          </button>
          <div className="scrubber">
            <span>{clock((beat * 60) / playbackBpm)}</span>
            <div className="track">
              {range && (
                <b
                  style={{
                    left: (range.start / score.duration) * 100 + '%',
                    width: ((range.end - range.start) / score.duration) * 100 + '%',
                  }}
                />
              )}
              <input
                aria-label={t.playback}
                type="range"
                min={0}
                max={score.duration}
                step="any"
                value={beat}
                aria-valuetext={
                  t.bar +
                  ' ' +
                  now.number +
                  ' · ' +
                  visibleNotes.map((n) => label(n, lang) + n.octave).join(', ')
                }
                style={fill(beat / score.duration)}
                onChange={(e) => {
                  const at = cursor.nearest(+e.target.value)
                  if (at) move(at.at)
                }}
              />
            </div>
            <span>{clock((score.duration * 60) / playbackBpm)}</span>
          </div>
          <span className="bar-counter">
            {t.bar} <strong>{now.number}</strong> / {score.bars.length}
          </span>
          <i />
          <select
            className="speed"
            aria-label={t.speed}
            title={`${t.speed} · ${bpm} × ${formatNumber(speed)} = ${formatNumber(playbackBpm)} BPM`}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          >
            {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((value) => (
              <option key={value} value={value}>
                {formatNumber(value)}×
              </option>
            ))}
          </select>
          <div className="tempo">
            <button title={t.slow} onClick={() => setBpm(Math.max(25, bpm - 5))}>
              <Minus />
            </button>
            <button title={t.reset} onClick={() => setBpm(score.tempo)}>
              {bpm} <small>BPM</small>
            </button>
            <button title={t.fast} onClick={() => setBpm(Math.min(240, bpm + 5))}>
              <Plus />
            </button>
          </div>
          <button
            title={t.click}
            aria-pressed={click}
            onClick={() => configure({ metronome: !click })}
          >
            <Metronome />
          </button>
          <div className="volume">
            <button
              title={t.volume}
              aria-pressed={showVolume}
              onClick={() => setShowVolume(!showVolume)}
            >
              {volume ? <Volume2 /> : <VolumeX />}
            </button>
            {showVolume && (
              <div className="volume-pop">
                <input
                  type="range"
                  aria-label={t.volume}
                  min="0"
                  max="1"
                  step=".01"
                  style={fill(volume)}
                  value={volume}
                  onChange={(e) => configure({ volume: +e.target.value })}
                />
              </div>
            )}
          </div>
          <i />
          <button
            title={keys ? t.hideKeyboard : t.openKeyboard}
            aria-pressed={keys}
            onClick={() => configure({ keys: !keys })}
          >
            <Piano />
          </button>
        </div>
        {keys && <Keyboard active={visibleNotes} lang={lang} low={min} high={max} />}
      </div>
    </main>
  )
}
