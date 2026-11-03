import { Setup, FirstModel, ModelActivity } from './ui/Models'
import { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Music2,
  Piano,
  Plus,
  Settings2,
  X,
  Bookmark,
  ChartNoAxesColumn,
  PanelLeftClose,
  PanelLeftOpen,
  Trash2,
} from 'lucide-react'
import { Settings, loadPreferences, type Configure } from './ui/Settings'
import { Activity } from './ui/Activity'
import type { Exercise, Journal } from '../../shared/studio'
import { setVolume } from './music/sound'
import '@fontsource-variable/manrope'
import '@fontsource-variable/source-serif-4'
import './style.css'
import { languages, type Lang } from './i18n'
import type { Entry, Piece, StudioInfo } from '../../shared/studio'
import { parsePiece } from './music/score'
import { Player } from './ui/Player'
import { Import } from './ui/Import'
import xml from '../../../docs/research/reference.musicxml?raw'
import image from '../../../docs/research/piano.png'

const demoPiece = { title: 'First Light', pages: [{ xml, image }] }
type DialogKind = 'welcome' | 'import' | 'delete-piece' | null

function Mark() {
  return (
    <svg className="mark" viewBox="0 0 44 44" aria-hidden="true">
      <rect width="44" height="44" rx="13" fill="currentColor" />
      <g fill="white">
        <path d="M8 21 30 8.7q2.8-1.6 3.8 1.3l2.1 8.3q.5 2-1.5 2H19l-4.8 2H8z" />
        <path d="M8 24h28v6q0 2-2 2h-1v3h-2v-3H13v3h-2v-3h-1q-2 0-2-2z" />
      </g>
      <path d="M13 24v4m4-4v4m7-4v4m4-4v4m4-4v4" stroke="currentColor" strokeWidth="2" />
    </svg>
  )
}

const destinations = [
  ['library', BookOpen],
  ['session', Piano],
  ['exercises', Bookmark],
  ['progress', ChartNoAxesColumn],
  ['settings', Settings2],
] as const
type Section = (typeof destinations)[number][0]
export type Mode = 'study' | 'train' | 'perform'
const unavailable = new Set<Section | Mode>(['train', 'perform', 'exercises'])

function App({ initial }: { initial: StudioInfo }) {
  const [info, setInfo] = useState(initial)
  const [lang, setLang] = useState<Lang>(() =>
    localStorage.language === 'uk' || (!localStorage.language && initial.locale.startsWith('uk'))
      ? 'uk'
      : 'en',
  )
  const [prefs, setPrefs] = useState(loadPreferences)
  const configure: Configure = (updates) => {
    for (const [key, value] of Object.entries(updates)) localStorage.setItem(key, String(value))
    setPrefs((old) => ({ ...old, ...updates }))
  }
  const [section, setSection] = useState<Section>('session')
  const [components, openComponents] = useState(false)
  const [mode, setMode] = useState<Mode>('study')
  const [pieceId, setPieceId] = useState('demo')
  const [exercise, setExercise] = useState<Exercise>()
  const [journal, setJournal] = useState<Journal>({ exercises: [], playback: {} })
  const [modal, show] = useState<DialogKind>(localStorage.ready ? null : 'welcome')
  const dialog = useRef<HTMLDialogElement>(null)
  const [entries, setEntries] = useState<Entry[]>([])
  const [removing, setRemoving] = useState<Entry>()
  const [deleting, setDeleting] = useState(false)
  const [focus, setFocus] = useState(false)
  const [piece, setPiece] = useState<Piece>(demoPiece)
  const [current, setCurrent] = useState(0)
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const t = languages[lang]
  const noteLang = prefs.names === 'auto' ? lang : prefs.names
  useEffect(() => {
    setVolume(prefs.volume)
  }, [prefs.volume])
  useEffect(() => {
    document.documentElement.lang = lang
    localStorage.language = lang
  }, [lang])
  useEffect(() => {
    if (modal) dialog.current?.showModal()
    else dialog.current?.close()
  }, [modal])

  function reportError() {
    setError(t.error)
  }
  function navigationProps(id: Section | Mode) {
    const disabled = unavailable.has(id)
    return {
      disabled,
      title: disabled ? `${t[id]} — ${t.unavailable}` : t[id],
    }
  }
  function go(next: Section) {
    if (unavailable.has(next)) return
    openComponents(false)
    setSection(next)
    setFocus(false)
    setError('')
  }
  useEffect(() => {
    if (section === 'session' || section === 'settings') return
    let live = true
    window.studio
      .list()
      .then((items) => {
        if (live) setEntries(items)
      })
      .catch(reportError)
    window.studio
      .journal()
      .then((data) => {
        if (live) setJournal(data)
      })
      .catch(reportError)
    return () => {
      live = false
    }
  }, [section, info.workspace])

  function close() {
    if (modal === 'welcome') localStorage.ready = '1'
    show(null)
    setRemoving(undefined)
    setFiles([])
    setError('')
  }
  function open(next: Piece, id: string, exercise?: Exercise) {
    if (exercise && unavailable.has('train')) return
    setPiece(next)
    setCurrent((i) => i + 1)
    setPieceId(id)
    setExercise(exercise)
    setMode(exercise ? 'train' : 'study')
    go('session')
    close()
  }
  async function reopen(id: string, exercise?: Exercise) {
    if (id === pieceId && !exercise) {
      go('session')
      return
    }
    try {
      const next = id === 'demo' ? demoPiece : await window.studio.load(id)
      parsePiece(next)
      open(next, id, exercise)
    } catch {
      setError(t.noScore)
    }
  }
  async function deletePiece() {
    if (!removing || deleting) return
    setDeleting(true)
    try {
      const id = removing.id
      setJournal(await window.studio.removePiece(id))
      setEntries((items) => items.filter((e) => e.id !== id))
      if (id === pieceId) {
        open(demoPiece, 'demo')
        go('library')
      } else close()
    } catch {
      setError(t.deleteFailed)
    } finally {
      setDeleting(false)
    }
  }
  async function saveExercise(item: Exercise, remove = false) {
    try {
      setJournal(await window.studio.exercise(item, remove))
      return true
    } catch {
      reportError()
      return false
    }
  }
  function startImport(input: File[] = []) {
    setFiles(input)
    show('import')
  }
  async function changeWorkspace() {
    try {
      const next = await window.studio.chooseWorkspace()
      if (next.workspace !== info.workspace) {
        setInfo(next)
        setEntries([])
        open(demoPiece, 'demo')
        go('library')
      }
    } catch {
      setError(t.error)
    }
  }
  const language = (
    <label className="setting">
      {t.lang}
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
        <option value="en">{languages.en.nativeName}</option>
        <option value="uk">{languages.uk.nativeName}</option>
      </select>
    </label>
  )
  const importButton = (
    <button className="primary" onClick={() => startImport()}>
      <Plus />
      {t.open}
    </button>
  )
  return (
    <Setup.Provider
      value={() => {
        go('settings')
        openComponents(true)
      }}
    >
      <div
        className={'app' + (prefs.compact ? ' compact' : '') + (focus ? ' focused' : '')}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          if (!modal && e.dataTransfer.files.length) startImport(Array.from(e.dataTransfer.files))
        }}
      >
        {!focus && (
          <nav aria-label={t.side}>
            <Mark />
            {destinations.map(([id, Icon]) => (
              <button
                key={id}
                data-nav={id}
                aria-pressed={section === id}
                aria-label={t[id]}
                {...navigationProps(id)}
                onClick={() => go(id)}
              >
                <Icon />
                <span>{t[id]}</span>
              </button>
            ))}
            <button
              className="collapse"
              title={prefs.compact ? t.expand : t.collapse}
              onClick={() => configure({ compact: !prefs.compact })}
            >
              {prefs.compact ? <PanelLeftOpen /> : <PanelLeftClose />}
            </button>
          </nav>
        )}
        <div className="content">
          {!focus && (
            <header>
              <div className="brand">
                <div>
                  OpenPiano<small>Studio</small>
                </div>
              </div>
              {section === 'session' && (
                <div className="modes" aria-label={t.modes}>
                  {(['study', 'train', 'perform'] as const).map((id) => (
                    <button
                      key={id}
                      data-mode={id}
                      aria-pressed={mode === id}
                      {...navigationProps(id)}
                      onClick={() => setMode(id)}
                    >
                      {t[id]}
                    </button>
                  ))}
                </div>
              )}
              {section !== 'settings' && <ModelActivity t={t.ai} />}
              {importButton}
            </header>
          )}
          {error && !modal && (
            <div className="warn" role="alert">
              {error}
              <button title={t.close} onClick={() => setError('')}>
                <X />
              </button>
            </div>
          )}
          <div className="player" hidden={section !== 'session'}>
            <Player
              key={current}
              {...{ piece, pieceId, t, prefs, configure, focus, mode, exercise, saveExercise }}
              onPractice={unavailable.has('train') ? undefined : () => setMode('train')}
              demo={piece === demoPiece}
              lang={noteLang}
              onFocus={() => setFocus(!focus)}
              paused={section !== 'session' || !!modal}
              onError={reportError}
            />
          </div>
          {section === 'library' && (
            <main className="library page-content">
              <h1>{t.library}</h1>
              {[{ id: 'demo', title: t.demo, date: 0, pageCount: 1 }, ...entries].map((e) => (
                <div className="library-entry" key={e.id}>
                  <button className="open-piece" onClick={() => reopen(e.id)}>
                    {e.id === 'demo' ? <Mark /> : <Music2 />}
                    <div>
                      {e.title}
                      <small>
                        {e.id === 'demo'
                          ? t.example
                          : new Date(e.date).toLocaleDateString(lang) +
                            ' · ' +
                            e.pageCount +
                            ' ' +
                            t.pages}
                      </small>
                    </div>
                    {pieceId === e.id && <span className="tag">{t.resume}</span>}
                    <ChevronRight />
                  </button>
                  {e.id !== 'demo' && (
                    <button
                      className="remove-piece"
                      title={t.deletePiece}
                      aria-label={t.deletePiece + ' · ' + e.title}
                      onClick={() => {
                        setError('')
                        setRemoving(e)
                        show('delete-piece')
                      }}
                    >
                      <Trash2 />
                    </button>
                  )}
                </div>
              ))}
              {!entries.length && <p>{t.empty}</p>}
            </main>
          )}
          {(section === 'exercises' || section === 'progress') && (
            <Activity
              {...{ entries, journal, lang, section, t }}
              open={reopen}
              remove={(item) => saveExercise(item, true)}
              resume={() => {
                go('session')
                if (section === 'exercises' && !unavailable.has('train')) setMode('train')
              }}
            />
          )}
          {section === 'settings' && (
            <Settings
              components={components}
              {...{ info, t, language, prefs, configure, changeWorkspace }}
              onError={reportError}
            />
          )}
        </div>
        <dialog
          ref={dialog}
          className={modal || ''}
          aria-labelledby="dialog-heading"
          onCancel={(e) => {
            e.preventDefault()
            if (modal !== 'welcome' && !deleting) close()
          }}
        >
          {modal !== 'welcome' && modal !== 'delete-piece' && (
            <button className="close" title={t.close} onClick={close}>
              <X />
            </button>
          )}
          {modal === 'delete-piece' && removing && (
            <>
              <h2 id="dialog-heading">{t.deleteTitle}</h2>
              <strong>{removing.title}</strong>
              <p>{t.deleteHint}</p>
              {error && <p role="alert">{error}</p>}
              <footer>
                <button className="chip" disabled={deleting} onClick={close}>
                  {t.cancel}
                </button>
                <button className="confirm-delete" disabled={deleting} onClick={deletePiece}>
                  <Trash2 /> {t.deletePiece}
                </button>
              </footer>
            </>
          )}
          {modal === 'import' && (
            <Import t={t} available={info.engine} open={open} close={close} dropped={files} />
          )}
          {modal === 'welcome' && (
            <>
              <div className="hero">
                <Mark />
                <div className="motif" aria-hidden="true">
                  {Array.from({ length: 10 }, (_, i) => (
                    <i key={i} />
                  ))}
                </div>
              </div>
              <h2 id="dialog-heading">{t.welcome}</h2>
              <p>{t.intro}</p>
              {language}
              <div className="ready">
                <CheckCircle2 />
                <div>
                  <strong>{t.ready}</strong>
                  <p>{info.engine ? t.includes : t.missing}</p>
                </div>
              </div>
              <FirstModel t={t.ai} close={close} />
              <button className="primary" onClick={close}>
                {t.ai.without}
                <ChevronRight />
              </button>
            </>
          )}
        </dialog>
      </div>
    </Setup.Provider>
  )
}
window.studio
  .info()
  .then((initial) => createRoot(document.getElementById('root')!).render(<App initial={initial} />))
