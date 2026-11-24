import { useRef, useState, useEffect } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  FileMusic,
  FilePlus2,
  LoaderCircle,
  RotateCw,
  Upload,
  X,
} from 'lucide-react'
import type { Piece } from '../../../shared/studio'
import type { Strings } from '../i18n'
import { parsePiece } from '../music/score'
import { extensions, prepare, rotate, type Sheet } from '../import/files'

type Props = {
  t: Strings
  available: boolean
  open: (piece: Piece, id: string) => void
  close: () => void
  dropped: File[]
}

export function Import({ t, available, open, close, dropped }: Props) {
  const picker = useRef<HTMLInputElement>(null)
  const abort = useRef(new AbortController())
  const [pages, setPages] = useState<Sheet[]>([])
  const [title, setTitle] = useState('')
  const [stage, setStage] = useState('')
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const [scanFingering, setScanFingering] = useState(true)
  const [invalid, setInvalid] = useState('')
  const xml = !!pages[0]?.xml && !pages[0].image

  useEffect(() => {
    const controller = abort.current
    if (dropped.length) void add(dropped)
    return () => {
      controller.abort()
      void window.studio.cancel()
    }
  }, [])
  async function add(files: File[]) {
    if (!files.length || stage) return
    setStage(t.preparing)
    setError('')
    try {
      const extra = await prepare(files, abort.current.signal)
      if (pages.length && (extra[0].xml || xml)) throw Error('mixed')
      const all = [...pages, ...extra]
      if (all.length > 50 || all.reduce((sum, p) => sum + (p.image?.length || 0), 0) > 120_000_000)
        throw Error('limit')
      if (!title) setTitle(files[0].name.replace(/\.[^/.]+$/, ''))
      setPages(all)
    } catch (e) {
      if (!abort.current.signal.aborted)
        setError(
          e instanceof Error && e.message === 'limit'
            ? t.limit
            : e instanceof Error && e.message === 'mixed'
              ? t.mixed
              : t.invalid,
        )
    } finally {
      setStage('')
    }
  }
  function move(index: number, inc: number) {
    const all = [...pages]
    const [target] = all.splice(index, 1)
    all.splice(index + inc, 0, target)
    setPages(all)
  }
  async function turn(page: Sheet) {
    setStage(t.preparing)
    try {
      const image = await rotate(page.image!)
      setPages(pages.map((p) => (p === page ? { ...p, image, xml: undefined } : p)))
      setError('')
    } finally {
      setStage('')
    }
  }
  async function submit() {
    setError('')
    setInvalid('')
    const results: Piece['pages'] = []
    let failure = t.invalid
    try {
      for (const [i, p] of pages.entries()) {
        abort.current.signal.throwIfAborted()
        let output = p.xml
        if (!output) {
          failure = t.failed + ' (' + (i + 1) + ')'
          setStage(t.processing + ' ' + (i + 1) + ' / ' + pages.length)
          setInvalid(p.key)
          output = await window.studio.recognize(p.image!)
          abort.current.signal.throwIfAborted()
          parsePiece({ title, pages: [{ xml: output }] })
          // Reordering or retrying a later page keeps already completed work.
          setPages((old) => old.map((s) => (s.key === p.key ? { ...s, xml: output } : s)))
        }
        results.push({ xml: output, image: p.image })
      }
      const piece = { title: title.trim(), pages: results }
      failure = t.invalid
      parsePiece(piece)
      setStage(t.save)
      failure = t.error
      const entry = await window.studio.save(piece, scanFingering)
      if (!abort.current.signal.aborted) open(piece, entry.id)
    } catch {
      if (!abort.current.signal.aborted) {
        setError(failure)
        setStage('')
      }
    } finally {
      if (!xml && !abort.current.signal.aborted) await window.studio.cancel()
    }
  }
  return (
    <>
      <h2 id="dialog-heading">{t.open}</h2>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        accept={extensions}
        onChange={(e) => {
          void add(Array.from(e.target.files || []))
          e.target.value = ''
        }}
      />
      {!pages.length && !stage ? (
        <div
          className={'drop ' + (over ? 'over' : '')}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setOver(false)
            void add(Array.from(e.dataTransfer.files))
          }}
        >
          <Upload size={34} />
          <strong>{t.drop}</strong>
          <p>{t.format}</p>
          <button className="primary" onClick={() => picker.current?.click()}>
            {t.chooseFiles}
          </button>
          <p>{t.combine}</p>
        </div>
      ) : null}
      {!!pages.length && (
        <>
          <label className="field">
            {t.title}
            <input
              value={title}
              disabled={!!stage}
              maxLength={100}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          {!xml && <p>{t.arrange}</p>}
          <div className="thumbs">
            {pages.map((p, i) => (
              <div key={p.key} className={'thumb ' + (error && invalid === p.key ? 'bad' : '')}>
                {p.image ? <img src={p.image} alt={p.name} /> : <FileMusic size={42} />}
                <span title={p.name}>
                  {i + 1} · {p.name}
                </span>
                <div>
                  {!xml && (
                    <>
                      <button
                        disabled={!!stage || i === 0}
                        title={t.prev}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowLeft />
                      </button>
                      <button
                        disabled={!!stage || i === pages.length - 1}
                        title={t.next}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowRight />
                      </button>
                      <button disabled={!!stage} title={t.rotate} onClick={() => turn(p)}>
                        <RotateCw />
                      </button>
                    </>
                  )}
                  <button
                    title={t.remove}
                    disabled={!!stage}
                    onClick={() => {
                      setPages(pages.filter((x) => x !== p))
                      setError('')
                      if (pages.length === 1) setTitle('')
                    }}
                  >
                    <X />
                  </button>
                </div>
              </div>
            ))}
            {!xml && !stage && (
              <button className="add" onClick={() => picker.current?.click()}>
                <FilePlus2 />
                {t.add}
              </button>
            )}
          </div>
          {!xml && (
            <label className="scan-fingering">
              <input
                type="checkbox"
                checked={scanFingering}
                disabled={!!stage}
                onChange={(e) => setScanFingering(e.target.checked)}
              />
              <span>
                {t.fingering.recognize}
                <small>{t.fingering.recognizeHint}</small>
              </span>
            </label>
          )}
        </>
      )}
      {stage && (
        <div className="busy">
          <LoaderCircle className="spin" />
          {stage}
        </div>
      )}
      {(error || (!xml && !available)) && (
        <div className="warn">
          <CircleAlert />
          {error || t.missing}
        </div>
      )}
      <footer>
        <button onClick={close} disabled={stage === t.save}>
          {t.cancel}
        </button>
        {!!pages.length && (
          <button
            className="primary"
            onClick={submit}
            disabled={!title.trim() || !!stage || (!xml && !available)}
          >
            {xml ? t.load : t.scan}
          </button>
        )}
      </footer>
    </>
  )
}
