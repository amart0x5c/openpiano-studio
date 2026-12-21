import { useProviders } from './Providers'
import { HandControls } from '../hands/HandControls'
import { Hands } from '../hands/Hands'
import { useFingering } from '../hands/useFingering'
import { usePrinted } from '../hands/usePrinted'
import { PerformanceReport } from './PerformanceReport'
import { usePractice } from './usePractice'
import { defaults, PracticeBar, PracticeStatus } from './Practice'
import { useInstrument } from './useInstrument'
import { keyLayout } from '../music/keyboard'
import { FallingNotes } from './FallingNotes'
import { MidiBadge, useMidi } from './Midi'
import { MicrophoneButton } from './Microphone'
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
  ListMusic,
  Repeat,
  Minus,
  Plus,
  Volume2,
  VolumeX,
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
import { playbackSpeeds, sameExercise } from '../../../shared/exercises'
import { exerciseSelection } from '../music/exercise'
import { selectionSpan, parsePiece, type Note } from '../music/score'
import { fingerSign, selectionLabel, type Sign } from '../music/signs'
import { MetronomeControls } from './MetronomeControls'
import { perform, previewNotes, startPulse } from '../music/sound'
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
  exercises: Exercise[]
  saveExercise: (exercise: Exercise) => Promise<boolean>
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
  exercises,
  saveExercise,
  onError,
}: Props) {
  const [chat, onChat] = useState(false)
  const [guide, setGuide] = useState<Sign>()
  const review = useReview(piece, pieceId, t, paused)
  const { chatEnabled } = useProviders()
  const showAI = mode !== 'perform' && (chatEnabled || review.available)
  useEffect(() => {
    if (!showAI) onChat(false)
  }, [showAI])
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
  const interactive = training || performing
  const whole = useMemo(() => ({ start: 0, end: score.duration }), [score])
  const { labels: show, keys, volume, metronome: click } = prefs
  const [first, setFirst] = useState(exercise?.first ?? 1)
  const [last, setLast] = useState(exercise?.last ?? score.bars.length)
  const [staff, setStaff] = useState<StaffChoice>(exercise?.staff ?? 0)
  const [settings, setSettings] = useState({
    ...defaults,
    timed: exercise?.timed ?? defaults.timed,
  })
  const [{ notes: selected, signs }, setSelection] = useState<{
    notes: Note[]
    signs: Sign[]
  }>(() =>
    exercise?.ids ? exerciseSelection(score, exercise.ids, t) : { notes: idle, signs: noSigns },
  )
  const restSigns = useMemo(() => signs.filter((s) => s.rest), [signs])
  const rests = useMemo(() => restSigns.map((s) => s.rest!), [restSigns])
  const span = useMemo(() => selectionSpan(selected, rests), [selected, rests])
  const [rollZoom, setRollZoom] = useState(restored?.rollZoom ?? 100)
  const [beat, setBeat] = useState(() => {
    if (!exercise) return restored && restored.beat < score.duration ? restored.beat : 0
    // Include any silence before the first attack, just like restarting the exercise.
    return span?.start ?? score.bars[first - 1].start
  })
  const [playing, setPlaying] = useState(false)
  const [bpm, setBpm] = useState(exercise?.tempo ?? score.tempo)
  useEffect(() => {
    if (!exercise) setBpm(score.tempo)
  }, [score.tempo])
  const formatNumber = useMemo(() => new Intl.NumberFormat(t.locale).format, [t])
  const [speed, setSpeed] = useState(exercise?.speed ?? 1)
  const playbackBpm = bpm * speed
  const tempo = useRef(playbackBpm)
  tempo.current = playbackBpm
  const hasImages = piece.pages.every((p) => p.image)
  const [pageZoom, setPageZoom] = useState(restored?.zoom ?? 100)
  const [view, setView] = useState<View>(
    restored && (hasImages || restored.view === 'falling') ? restored.view : 'score',
  )
  const roll = view === 'falling'
  const zoom = roll ? rollZoom : pageZoom
  const setZoom = roll ? setRollZoom : setPageZoom
  const hasSelection = !!(selected.length || signs.length)
  function clearSelection() {
    setSelection({ notes: idle, signs: noSigns })
    setOnly(false)
  }
  const previousScore = useRef(score)
  useEffect(() => {
    if (previousScore.current === score) return
    previousScore.current = score
    // A stored review can arrive after opening the exercise. Rebind its events.
    if (training && selected.length)
      setSelection(
        exerciseSelection(
          score,
          [...selected, ...rests].map((n) => n.id),
          t,
        ),
      )
    else clearSelection()
  }, [score])
  const summary = useMemo(() => selectionLabel(selected, signs, t), [selected, signs, t])
  const [only, setOnly] = useState(!!signs.length)
  const [studyLoop, setStudyLoop] = useState(false)
  const [trainLoop, setTrainLoop] = useState(false)
  const loop = training ? trainLoop : !performing && studyLoop
  const [showVolume, setShowVolume] = useState(false)
  const [positioned, setPositioned] = useState(!!exercise)
  const anchor = useRef(selected[0]?.start ?? 0)
  const pos = useRef(beat)
  const viewport = useSession(prefs.reopenLast, pieceId, view, pageZoom, rollZoom, pos, restored)
  const finished = useRef(false)
  const [min, max] = useMemo(
    () => score.notes.reduce(([a, b], n) => [Math.min(a, n.midi), Math.max(b, n.midi)], [60, 60]),
    [score],
  )
  const bookmark = useMemo<Exercise>(() => {
    const item: Exercise = { pieceId, first, last, staff, tempo: bpm }
    if (settings.timed) item.timed = true
    if (speed !== 1) item.speed = speed
    if (training && selected.length) item.ids = [...selected, ...rests].map((n) => n.id).sort()
    return item
  }, [training, pieceId, first, last, staff, bpm, settings.timed, speed, selected, rests])
  const saved = useMemo(
    () => exercises.some((ex) => sameExercise(ex, bookmark)),
    [exercises, bookmark],
  )
  const passage = useMemo(() => {
    const a = score.bars[first - 1],
      b = score.bars[last - 1]
    return a && b ? { start: a.start, end: b.start + b.length } : null
  }, [first, last, score])
  const range = performing
    ? whole
    : training
      ? selected.length
        ? span
        : passage
      : selected.length > 1 || signs.length > 0 || only || loop
        ? span
        : null
  const notes = useMemo(() => {
    if (training) {
      const source = selected.length ? selected : score.notes
      return staff ? source.filter((n) => n.staff === staff) : source
    }
    if (mode === 'study' && only && (selected.length || rests.length)) return selected
    return score.notes
  }, [mode, training, staff, only, selected, rests, score])
  const both = useMemo(() => score.notes.some((n) => n.staff === 2), [score])
  const backing = useMemo(
    () =>
      training && settings.backing && staff ? score.notes.filter((n) => n.staff !== staff) : idle,
    [training, settings.backing, staff, score],
  )
  const now = score.bars.find((b) => b.start + b.length > beat + 1e-7) ?? score.bars.at(-1)!
  const cursor = useMemo(() => makeCursor(notes, rests), [notes, rests])
  const playable = useMemo(
    () =>
      !range ||
      (!training && rests.length > 0) ||
      notes.some((n) => n.start < range.end && n.start + n.length > range.start),
    [range, notes, rests, training],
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
  const midi = useMidi()
  const listening = !!midi.mic.meter
  const clickEnabled = useRef(click)
  clickEnabled.current = click
  // A free pulse owns wait mode throughout. Timed practice (including the
  // count-in) and Study take over as soon as their score clock starts.
  const freePulse =
    click && prefs.continuousClick && !paused && (!playing || (training && !settings.timed))
  // On pause the cursor snaps back to a note. Preserve the pulse phase
  // from the last playing frame instead of starting a fresh beat there.
  const phase = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (freePulse)
      return startPulse(() => tempo.current, Math.max(1, Math.round(now.length)), phase.current)
  }, [freePulse, now.length])
  useEffect(() => {
    phase.current = playing && click && !freePulse && !paused ? beat - now.start : undefined
  }, [playing, click, freePulse, paused, beat, now.start])
  const practice = usePractice({
    listening,
    score,
    notes,
    range: interactive ? range : null,
    performing,
    backing,
    running: interactive && playing && !paused,
    timed: performing || settings.timed,
    click: click && !freePulse,
    loop,
    accelerate: settings.accelerate,
    countIn: performing || settings.countIn,
    bpm: playbackBpm,
    beat,
    seek,
    faster: () => setBpm((v) => Math.min(240, v + 5)),
    end: () => {
      setPlaying(false)
      seek(
        Math.max(range?.start ?? 0, cursor.pause((range?.end ?? score.duration) - 1e-6)?.at ?? 0),
      )
      finished.current = true
    },
  })
  const instrument = useInstrument(!paused, interactive && prefs.computerKeys, practice.press)
  const lockedTempo = performing && (playing || practice.inProgress)
  const results = useRef<HTMLDialogElement>(null)
  const layout = useMemo(
    () =>
      keyLayout(
        Math.min(min, instrument.base ?? min),
        Math.max(max, (instrument.base ?? 0) + 12),
        !!midi.active || listening,
      ),
    [min, max, instrument.base, midi.active, listening],
  )
  const showPosition = !training && !performing && prefs.showHands && keys && !hasSelection
  const active = audition.length
    ? audition
    : playing || positioned || showPosition
      ? cursor.sounding(beat)
      : idle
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
    if (interactive) return
    const point = cursor.pause(pos.current)
    if (point) seek(Math.max(range?.start ?? 0, point.at))
  }
  function move(at: number) {
    practice.reset()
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
    if (interactive) {
      move(begin)
      return
    }
    const note = cursor.starts.find((e) => e.at >= begin && e.at < (range?.end ?? score.duration))
    move(cursor.sounding(begin).length ? begin : (note?.at ?? begin))
  }
  function practiceBars(from: number, to: number, hand?: StaffChoice) {
    cancelPreview()
    setPlaying(false)
    practice.reset()
    if (hand === undefined) clearSelection()
    const begin =
      hand !== undefined && selected.length && span ? span.start : score.bars[from - 1].start
    hand ??= staff
    setStaff(hand)
    setFirst(from)
    setLast(to)
    seek(begin)
    setPositioned(true)
  }
  function pick(items: Note[], extend = false, pickedSigns: Sign[] = noSigns) {
    if (performing) return
    cancelPreview()
    if (training) {
      setPlaying(false)
      practice.reset()
    }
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
    if (training && chosen.length) {
      setFirst(chosen[0].bar)
      setLast(chosen.at(-1)!.bar)
      if (staff && !chosen.some((n) => n.staff === staff)) setStaff(0)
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
    if (!playable || (interactive && midi.mic.enabled && !listening)) return
    if (performing && !practice.inProgress) {
      practice.reset()
      seek(0)
    }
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
  // Do not count misses after the microphone stops or disconnects.
  const wasListening = useRef(listening)
  useEffect(() => {
    if (wasListening.current && !listening && interactive && playing) freeze()
    wasListening.current = listening
  }, [listening, interactive, playing])
  const lastMode = useRef(mode)
  useEffect(() => {
    if (lastMode.current === mode) return
    cancelPreview()
    setPlaying(false)
    practice.reset()
    lastMode.current = mode
    if (training && selected.length) {
      setFirst(selected[0].bar)
      setLast(selected.at(-1)!.bar)
      setStaff(0)
      seek(span!.start)
      setPositioned(true)
    } else if (training) {
      practiceBars(1, score.bars.length, 0)
      if (beat > 0 && beat < score.duration) seek(beat)
    }
    if (performing) {
      seek(0)
      setGuide(undefined)
      if (view === 'source' || view === 'both') setView('score')
      clearSelection()
      setPositioned(true)
    }
  }, [mode])
  useEffect(() => {
    if (paused && playing) freeze()
  }, [paused])

  useEffect(() => {
    if (!playing || paused || interactive) return
    if (range && (pos.current >= range.end || pos.current < range.start)) seek(range.start)
    return perform(
      {
        score,
        notes,
        start: pos.current,
        tempo: () => tempo.current,
        click: () => clickEnabled.current,
        range,
        loop,
      },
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
  }, [playing, paused, score, notes, loop, range, cursor, interactive])
  const lastBar = useRef(now.number)
  lastBar.current = now.number
  useEffect(() => {
    if (!playing || paused || training) return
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
  }, [playing, paused, pieceId, training])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement &&
          e.target.closest('dialog, .assistant, .hand-menu, .metronome-menu'))
      )
        return
      if (paused || e.altKey || e.metaKey || e.ctrlKey || e.target instanceof HTMLSelectElement)
        return
      if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return
      if (e.code === 'Space') {
        if (e.target instanceof HTMLElement && e.target.matches('[data-kind="fingering"]')) return
        e.preventDefault()
        if (!e.repeat) start()
      }
      if (!performing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (e.target instanceof HTMLInputElement && !e.target.closest('.track')) return
        e.preventDefault()
        const event = e.key === 'ArrowLeft' ? prev : next
        if (event) move(event.at)
      }
      if (e.key === 'Escape') {
        if (document.querySelector('.training-menu')) return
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
    audition.length || playing || positioned || showPosition
      ? active
      : single
        ? [single]
        : selected.filter((n) => n.start === span?.start)
  const feedback = practice.feedback
  const waiting =
    training &&
    !settings.timed &&
    !feedback.done &&
    practice.upcoming &&
    beat >= practice.upcoming.notes[0].start - 1e-6
  const highlight = waiting ? practice.upcoming!.notes : active
  const suggested = training
    ? settings.hints && !feedback.done
      ? settings.timed && playing
        ? active
        : (practice.upcoming?.notes ?? idle)
      : idle
    : visibleNotes
  const hints = !performing && (!training || settings.hints)
  const showHands = hints && keys && prefs.showHands
  const fixedSide = training && staff !== 0
  const side = fixedSide ? staff : prefs.handSide
  const printed = usePrinted(score, pieceId)
  const status = useFingering(
    score,
    showHands || (hints && prefs.noteFingers),
    side,
    printed.active ? printed.matches : undefined,
  )
  const fingers = hints && prefs.noteFingers ? status.fingers : undefined
  const showOriginal = hints && printed.visible
  const scoreFingers = useMemo(() => {
    const marks = new Map<string, Sign>()
    // Fixed digits stay hidden when the original numbers are off. They are
    // never re-labelled as suggestions from the automatic hand plan.
    if (fingers)
      for (const [note, number] of fingers) {
        if (note.finger || ((printed.active || showOriginal) && printed.matches?.has(note)))
          continue
        marks.set(note.id, fingerSign(note, number, 'automatic', lang, t))
      }
    if (showOriginal && printed.matches)
      for (const [note, number] of printed.matches) {
        marks.set(note.id, fingerSign(note, number, 'scan', lang, t))
      }
    return marks.size ? marks : undefined
  }, [fingers, printed.active, printed.matches, showOriginal, lang, t])
  const guideKey = useMemo(
    () => (guide?.fingering ? score.notes.find((n) => n.id === guide.ids[0])?.midi : undefined),
    [score, guide],
  )
  useEffect(() => {
    // A toggle can hide a digit or replace it with a different suggestion.
    // Keep the rest of a mixed selection intact.
    const visible = (s: Sign) => {
      if (!s.fingering) return true
      if (view !== 'score' && view !== 'both') return false
      if (s.fingering.source === 'musicxml') return showOriginal
      return scoreFingers?.get(s.ids[0])?.id === s.id
    }
    if (guide && !visible(guide)) setGuide(undefined)
    if (signs.some((s) => !visible(s)))
      setSelection({ notes: selected, signs: signs.filter(visible) })
  }, [guide, signs, selected, scoreFingers, showOriginal, view])
  // A single-note preview and "Hear together" show only the keys being auditioned.
  const handNotes = audition.length
    ? audition
    : !training && !playing && !positioned && hasSelection
      ? selected
      : notes
  const handTime =
    training && !settings.timed && practice.upcoming
      ? Math.max(beat, practice.upcoming.notes[0].start)
      : beat
  const piano = keys && (
    <Keyboard
      hands={
        showHands &&
        status.fingers &&
        !(training && feedback.done) && (
          <Hands
            notes={handNotes}
            fingers={status.fingers}
            time={handTime}
            layout={layout}
            numbers={prefs.handNumbers}
            transparency={prefs.handTransparency}
            unavailable={t.fingering.unavailable}
          />
        )
      }
      active={performing ? idle : suggested}
      guideKey={guideKey}
      lang={lang}
      instrument={instrument}
      layout={layout}
      matched={training ? feedback.matched : undefined}
      wrong={training ? feedback.wrong : undefined}
      letters={prefs.keyLetters}
    />
  )
  return (
    <main className={'workspace ' + (focus ? 'focus' : '')}>
      <div className="tools">
        <div className="piece-title">
          <h1 title={demo ? t.demo : title}>{demo ? t.demo : title}</h1>
          <span>
            {score.bars.length} {t.bars} <i /> {score.meter}
          </span>
        </div>
        <div className="segmented">
          {(
            [
              ['score', Music2],
              ['source', Image],
              ['both', Columns2],
              ['falling', ListMusic],
            ] as const
          )
            .filter(([id]) => (hasImages && !performing) || id === 'score' || id === 'falling')
            .map(([id, Icon]) => (
              <button
                key={id}
                data-view={id}
                title={t[id]}
                aria-pressed={view === id}
                onClick={() => setView(id)}
              >
                <Icon />
                {t[id]}
              </button>
            ))}
        </div>
        <div className="controls">
          {showAI && (
            <button
              className="assistant-toggle"
              aria-pressed={chat}
              title={chatEnabled ? t.ai.assistant : t.ai.reviewSwitch}
              onClick={() => onChat(!chat)}
            >
              <MessageCircle />
              <span>{chatEnabled ? t.ai.assistant : t.ai.reviewSwitch}</span>
              {!!review.checking && <i className="busy-dot" />}
              {review.available &&
                !!review.saved?.items.some((i) => i.decision !== 'dismissed') && (
                  <b>{review.saved.items.filter((i) => i.decision !== 'dismissed').length}</b>
                )}
            </button>
          )}
          <button
            className="name-toggle"
            title={t.showNames}
            aria-pressed={show && !performing}
            disabled={performing}
            onClick={() => configure({ labels: !show })}
          >
            Aa<span>{t.names}</span>
          </button>
          {(view === 'score' || view === 'both') && (printed.available || printed.written) && (
            <button
              className="fingering-toggle"
              title={
                !hints
                  ? t.fingering.disabled
                  : showOriginal
                    ? t.fingering.hideOriginal
                    : t.fingering.showOriginal
              }
              aria-label={t.fingering.label}
              aria-pressed={showOriginal}
              disabled={!hints || printed.saving || printed.scanning || printed.failed}
              onClick={() => void printed.change({ visible: !printed.visible })}
            >
              123<span>{t.fingering.label}</span>
            </button>
          )}
          {printed.saveError && (
            <small className="fingering-error" role="alert">
              {t.fingering.saveError}
            </small>
          )}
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
        <PracticeBar
          t={t}
          bars={score.bars.length}
          first={first}
          last={last}
          staff={staff}
          range={practiceBars}
          settings={settings}
          loop={loop}
          both={both}
          selected={!!selected.length}
          saved={saved}
          save={
            playable && range && (!hasSelection || selected.length > 0)
              ? () => saveExercise(bookmark)
              : undefined
          }
          change={(changes) => {
            if (
              changes.timed !== undefined ||
              changes.backing !== undefined ||
              changes.countIn !== undefined
            )
              restart()
            setSettings({ ...settings, ...changes })
          }}
        />
      )}
      <ScoreView
        roll={
          roll && (
            <FallingNotes
              score={score}
              layout={layout}
              beat={beat}
              t={t}
              zoom={zoom}
              setZoom={setRollZoom}
              selected={selected}
              range={range}
              staff={training ? staff : 0}
              keys={piano}
              fingers={fingers}
              active={highlight}
              names={show && !performing ? lang : null}
              pick={pick}
              move={performing ? undefined : move}
            />
          )
        }
        active={highlight}
        bpm={playbackBpm}
        fingers={scoreFingers}
        guide={guide}
        performing={performing}
        setGuide={setGuide}
        hideWritten={!showOriginal}
        viewport={viewport}
        setZoom={setZoom}
        {...{
          score,
          zoom,
          view,
          lang,
          playing,
          selected,
          signs,
          currentRests,
          t,
          demo,
        }}
        chat={showAI && chat}
        onChat={onChat}
        review={review}
        title={demo ? t.demo : title}
        names={show && !performing ? lang : null}
        onPick={pick}
      />
      <div className="context">
        {midi.acoustic && <MicrophoneButton mic={midi.mic} t={t} />}
        {!playable ? (
          <span className="unavailable">{t.noStaff}</span>
        ) : interactive ? (
          <PracticeStatus
            performing={performing}
            practice={practice}
            t={t}
            lang={lang}
            instrument={instrument}
            settings={settings}
            playing={playing}
          />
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
            {roll ? t.coach.rollHelp : view === 'source' ? t.sourceHint : t.instruction}
          </span>
        )}
        {performing && feedback.report && (
          <button className="chip" onClick={() => results.current?.showModal()}>
            {t.recital.title}
          </button>
        )}
        {!training && (
          <>
            {' '}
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
          </>
        )}
      </div>
      <div className="deck">
        <div className="transport">
          <button className="restart" title={t.restart} onClick={restart}>
            <SkipBack fill="currentColor" />
          </button>
          <button
            className="previous-event"
            title={t.previousEvent}
            disabled={performing || !prev}
            onClick={() => move(prev.at)}
          >
            <StepBack fill="currentColor" />
          </button>
          <button
            title={
              playing ? t.pause : performing ? t.recital.begin : training ? t.coach.begin : t.play
            }
            className="play"
            disabled={!playable || (interactive && !playing && midi.mic.enabled && !listening)}
            onClick={start}
          >
            {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <button
            className="next-event"
            title={t.nextEvent}
            disabled={performing || !next}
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
              {range && !performing && (
                <b
                  style={{
                    left: (range.start / score.duration) * 100 + '%',
                    width: ((range.end - range.start) / score.duration) * 100 + '%',
                  }}
                />
              )}
              <input
                aria-label={t.playback}
                disabled={performing}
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
            disabled={lockedTempo}
            aria-label={t.speed}
            title={`${t.speed} · ${bpm} × ${formatNumber(speed)} = ${formatNumber(playbackBpm)} BPM`}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          >
            {playbackSpeeds.map((value) => (
              <option key={value} value={value}>
                {formatNumber(value)}×
              </option>
            ))}
          </select>
          <div className="tempo">
            <button
              disabled={lockedTempo}
              title={t.slow}
              onClick={() => setBpm(Math.max(25, bpm - 5))}
            >
              <Minus />
            </button>
            <button disabled={lockedTempo} title={t.reset} onClick={() => setBpm(score.tempo)}>
              {bpm} <small>BPM</small>
            </button>
            <button
              disabled={lockedTempo}
              title={t.fast}
              onClick={() => setBpm(Math.min(240, bpm + 5))}
            >
              <Plus />
            </button>
          </div>
          <MetronomeControls {...{ t, prefs, configure }} />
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
          {!performing && (
            <HandControls
              {...{ prefs, configure, t, side, fixedSide, status, printed }}
              enabled={hints}
            />
          )}
          <button
            title={keys ? t.hideKeyboard : t.openKeyboard}
            aria-pressed={keys}
            onClick={() => configure({ keys: !keys })}
          >
            <Piano />
          </button>
        </div>
        {!roll && piano}
      </div>
      {performing && feedback.report && !paused && (
        <PerformanceReport
          dialog={results}
          report={feedback.report}
          {...{ t, lang, score, pieceId, exercises, saveExercise }}
          retry={start}
        />
      )}
    </main>
  )
}
