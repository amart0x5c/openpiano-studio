import { useEffect, useMemo, useState, useRef, type CSSProperties } from 'react'
import {
  Pause,
  Play,
  SkipBack,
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
import type { Piece } from '../../../shared/studio'
import { label, type Strings, type Lang } from '../i18n'
import { bounds, parsePiece, type Note } from '../music/score'
import { perform, preview, setVolume } from '../music/sound'
import { Keyboard } from './Keyboard'
import { ScoreView, type View } from './ScoreView'
import demoPoints from '../music/demo-points.json'

function clock(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
}
function fill(p: number) {
  return { '--fill': p * 100 + '%' } as CSSProperties
}

type Props = {
  piece: Piece
  demo: boolean
  t: Strings
  lang: Lang
  focus: boolean
  onFocus: () => void
  paused: boolean
}
export function Player({ piece, demo, t, lang, focus, onFocus, paused }: Props) {
  const score = useMemo(() => {
    const s = parsePiece(piece)
    if (demo)
      s.pages[0].notes.forEach((n, i) => {
        n.point = demoPoints[i] as [number, number]
      })
    return s
  }, [piece, demo])
  const [beat, setBeat] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [bpm, setBpm] = useState(score.tempo)
  const [zoom, setZoom] = useState(100)
  const [view, setView] = useState<View>('score')
  const [show, setShow] = useState(true)
  const [keys, setKeys] = useState(true)
  const [selected, select] = useState<Note[]>([])
  const [only, setOnly] = useState(false)
  const [loop, setLoop] = useState(false)
  const [click, setClick] = useState(false)
  const [volume, volumeState] = useState(0.7)
  const [showVolume, setShowVolume] = useState(false)
  const anchor = useRef(0)
  const pos = useRef(0)
  const [min, max] = useMemo(
    () => score.notes.reduce(([a, b], n) => [Math.min(a, n.midi), Math.max(b, n.midi)], [60, 60]),
    [score],
  )
  const span = useMemo(() => (selected.length ? bounds(selected) : null), [selected])
  const range = selected.length > 1 || only || loop ? span : null
  const notes = only && selected.length ? selected : score.notes
  const now = score.bars.find((b) => b.start + b.length > beat + 1e-7) ?? score.bars.at(-1)!
  const activeKey = playing
    ? notes
        .filter((n) => n.start <= beat + 0.001 && n.start + n.length > beat + 0.001)
        .map((n) => n.id)
        .join(',')
    : ''
  const byId = useMemo(() => new Map(score.notes.map((n) => [n.id, n])), [score])
  const active = useMemo(
    () => (activeKey ? activeKey.split(',').map((id) => byId.get(id)!) : []),
    [activeKey, byId],
  )
  function seek(b: number) {
    pos.current = b
    setBeat(b)
  }
  function pick(items: Note[], extend = false) {
    setPlaying(false)
    let chosen = items
    if (extend && items.length && selected.length) {
      const a = items[0].start
      chosen = score.notes.filter(
        (n) => n.start >= Math.min(anchor.current, a) && n.start <= Math.max(anchor.current, a),
      )
    } else anchor.current = items[0]?.start ?? 0
    select(chosen)
    setOnly(false)
    if (chosen.length) seek(chosen[0].start)
    if (chosen.length === 1) preview([chosen[0].midi])
  }
  function start() {
    if (playing) {
      setPlaying(false)
      return
    }
    const begin = range?.start ?? 0
    if (pos.current < begin || pos.current >= (range?.end ?? score.duration) - 0.001) seek(begin)
    setPlaying(true)
  }
  useEffect(() => {
    if (paused) setPlaying(false)
  }, [paused])
  useEffect(() => {
    if (!playing || paused) return
    if (range && (pos.current >= range.end || pos.current < range.start)) seek(range.start)
    return perform({ score, notes, start: pos.current, bpm, click, range, loop }, seek, () => {
      setPlaying(false)
      seek(span?.start ?? 0)
    })
  }, [playing, paused, score, notes, bpm, loop, click, range, span])
  useEffect(() => {
    setVolume(volume)
  }, [volume])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (paused || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return
      if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) start()
      }
      if (e.key === 'Escape') {
        if (showVolume) setShowVolume(false)
        else if (selected.length) pick([])
        else if (focus) onFocus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const single = selected.length === 1 ? selected[0] : undefined
  const visibleNotes = playing
    ? active
    : single
      ? [single]
      : selected.filter((n) => n.start === selected[0].start)
  const hasImages = piece.pages.every((p) => p.image)
  return (
    <main className={'workspace ' + (focus ? 'focus' : '')}>
      <div className="tools">
        <div className="piece-title">
          <h1 title={demo ? t.demo : piece.title}>{demo ? t.demo : piece.title}</h1>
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
            className="name-toggle"
            title={t.showNames}
            aria-pressed={show}
            onClick={() => setShow((v) => !v)}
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
      <ScoreView
        {...{ score, zoom, view, lang, playing, active, selected, t, demo }}
        names={show ? lang : null}
        onPick={pick}
      />
      <div className="context">
        {span ? (
          <div className="selection">
            <b>{single ? label(single, lang) + single.octave : selected.length + ' ' + t.notes}</b>
            <span>
              {t.bar} {selected[0].bar}
              {selected.at(-1)!.bar !== selected[0].bar ? ' – ' + selected.at(-1)!.bar : ''}
            </span>
            <button
              className="chip"
              aria-pressed={only}
              onClick={() => {
                setOnly(!only)
                seek(span.start)
              }}
            >
              {t.only}
            </button>
            <button
              className="chip"
              onClick={() =>
                preview(score.notes.filter((n) => n.start === span.start).map((n) => n.midi))
              }
            >
              <AudioLines />
              {t.together}
            </button>
            <button onClick={() => pick([])} title={t.clear}>
              <X />
            </button>
          </div>
        ) : (
          <span className="hint">
            <MousePointer2 />
            {view === 'source' ? t.sourceHint : t.instruction}
          </span>
        )}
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
          <button
            title={t.restart}
            onClick={() => {
              setPlaying(false)
              seek(span?.start ?? 0)
            }}
          >
            <SkipBack fill="currentColor" />
          </button>
          <button title={playing ? t.pause : t.play} className="play" onClick={start}>
            {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <button title={t.loop} aria-pressed={loop} onClick={() => setLoop(!loop)}>
            <Repeat />
          </button>
          <div className="scrubber">
            <span>{clock((beat * 60) / bpm)}</span>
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
                step={0.01}
                value={beat}
                style={fill(beat / score.duration)}
                onChange={(e) => {
                  const b = Number(e.target.value)
                  setPlaying(false)
                  seek(b)
                  if (range && (b < range.start || b >= range.end)) pick([])
                }}
              />
            </div>
            <span>{clock((score.duration * 60) / bpm)}</span>
          </div>
          <span className="bar-counter">
            {t.bar} <strong>{now.number}</strong> / {score.bars.length}
          </span>
          <i />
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
          <button title={t.click} aria-pressed={click} onClick={() => setClick(!click)}>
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
                  onChange={(e) => volumeState(+e.target.value)}
                />
              </div>
            )}
          </div>
          <i />
          <button
            title={keys ? t.hideKeyboard : t.openKeyboard}
            aria-pressed={keys}
            onClick={() => setKeys(!keys)}
          >
            <Piano />
          </button>
        </div>
        {keys && <Keyboard active={visibleNotes} lang={lang} low={min} high={max} />}
      </div>
    </main>
  )
}
