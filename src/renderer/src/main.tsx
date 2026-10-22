import { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  FolderOpen,
  Music2,
  Piano,
  Plus,
  Settings2,
  X,
} from 'lucide-react'
import '@fontsource-variable/manrope'
import '@fontsource-variable/source-serif-4'
import './style.css'
import { languages, type Lang, type Names } from './i18n'
import type { Entry, Piece, StudioInfo } from '../../shared/studio'
import { parsePiece } from './music/score'
import { Player } from './ui/Player'
import { Import } from './ui/Import'
import xml from '../../../docs/research/reference.musicxml?raw'
import image from '../../../docs/research/piano.png'

const demoPiece = { title: 'First Light', pages: [{ xml, image }] }
type DialogKind = 'welcome' | 'settings' | 'import' | null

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

function App({ initial }: { initial: StudioInfo }) {
  const [info, setInfo] = useState(initial)
  const [lang, setLang] = useState<Lang>(() =>
    localStorage.language === 'uk' || (!localStorage.language && initial.locale.startsWith('uk'))
      ? 'uk'
      : 'en',
  )
  const [names, setNames] = useState<Names>(() =>
    ['en', 'uk'].includes(localStorage.names) ? localStorage.names : 'auto',
  )
  const [modal, show] = useState<DialogKind>(localStorage.ready ? null : 'welcome')
  const dialog = useRef<HTMLDialogElement>(null)
  const [library, showLibrary] = useState(false)
  const [entries, setEntries] = useState<Entry[]>([])
  const [focus, setFocus] = useState(false)
  const [piece, setPiece] = useState<Piece>(demoPiece)
  const [current, setCurrent] = useState(0)
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState('')
  const t = languages[lang]
  const noteLang = names === 'auto' ? lang : names
  useEffect(() => {
    document.documentElement.lang = lang
    localStorage.language = lang
    localStorage.names = names
  }, [lang, names])
  useEffect(() => {
    if (modal) dialog.current?.showModal()
    else dialog.current?.close()
  }, [modal])
  useEffect(() => {
    if (!library) return
    let live = true
    window.studio
      .list()
      .then((items) => {
        if (live) setEntries(items)
      })
      .catch(() => setError(t.error))
    return () => {
      live = false
    }
  }, [library, info.workspace, t])

  function close() {
    if (modal === 'welcome') localStorage.ready = '1'
    show(null)
    setFiles([])
    setError('')
  }
  function open(next: Piece) {
    setPiece(next)
    setCurrent((i) => i + 1)
    showLibrary(false)
    setFocus(false)
    close()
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
        open(demoPiece)
        showLibrary(true)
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
  const folder = (which: 'root' | 'workspace' | 'engine', title: string, path: string) => (
    <div className="folder">
      <div>
        <strong>{title}</strong>
        <span>{path}</span>
      </div>
      <button
        title={t.browse}
        onClick={() => window.studio.openFolder(which).catch(() => setError(t.error))}
      >
        <FolderOpen />
      </button>
    </div>
  )
  const importButton = (
    <button className="primary" onClick={() => startImport()}>
      <Plus />
      {t.open}
    </button>
  )
  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!modal && e.dataTransfer.files.length) startImport(Array.from(e.dataTransfer.files))
      }}
    >
      {!focus && (
        <header>
          <div className="brand">
            <Mark />
            <div>
              OpenPiano<small>Studio</small>
            </div>
          </div>
          <nav>
            <button aria-pressed={!library} onClick={() => showLibrary(false)}>
              <Piano />
              {t.practice}
            </button>
            <button aria-pressed={library} onClick={() => showLibrary(true)}>
              <BookOpen />
              {t.library}
            </button>
          </nav>
          <div className="actions">
            {importButton}
            <button title={t.settings} onClick={() => show('settings')}>
              <Settings2 />
            </button>
          </div>
        </header>
      )}
      <div className="player" hidden={library}>
        <Player
          key={current}
          piece={piece}
          demo={piece === demoPiece}
          lang={noteLang}
          t={t}
          focus={focus}
          onFocus={() => setFocus(!focus)}
          paused={library || !!modal}
        />
      </div>
      {library && (
        <main className="library">
          <h1>{t.library}</h1>
          <button onClick={() => open(demoPiece)}>
            <Mark />
            <div>
              {t.demo}
              <small>{t.example}</small>
            </div>
            <ChevronRight />
          </button>
          {entries.map((entry) => (
            <button
              key={entry.id}
              onClick={async () => {
                try {
                  const saved = await window.studio.load(entry.id)
                  parsePiece(saved)
                  open(saved)
                } catch {
                  setError(t.error)
                }
              }}
            >
              <Music2 />
              <div>
                {entry.title}
                <small>
                  {new Date(entry.date).toLocaleDateString(lang)} · {entry.pageCount} {t.pages}
                </small>
              </div>
              <ChevronRight />
            </button>
          ))}
          {!entries.length && <p>{t.empty}</p>}
          {error && !modal && <p className="warn">{error}</p>}
        </main>
      )}
      <dialog
        ref={dialog}
        className={modal || ''}
        aria-labelledby="dialog-heading"
        onCancel={(e) => {
          e.preventDefault()
          if (modal !== 'welcome') close()
        }}
      >
        {modal !== 'welcome' && (
          <button className="close" title={t.close} onClick={close}>
            <X />
          </button>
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
            <button className="primary" onClick={close}>
              {t.start}
              <ChevronRight />
            </button>
          </>
        )}
        {modal === 'settings' && (
          <>
            <h2 id="dialog-heading">{t.settings}</h2>
            {language}
            <label className="setting">
              {t.names}
              <select value={names} onChange={(e) => setNames(e.target.value as Names)}>
                <option value="auto">
                  {t.auto} · {t.noteList.slice(0, 3).join(' ')}
                </option>
                <option value="en">{t.letters} · C D E</option>
                <option value="uk">
                  {t.syllables} · {languages.uk.noteList.slice(0, 3).join(' ')}
                </option>
              </select>
            </label>
            <hr />
            {folder('workspace', t.data, info.workspace)}
            <p>{t.folderInfo}</p>
            <button className="chip" onClick={changeWorkspace}>
              {t.choose}
            </button>
            <hr />
            {info.engine ? (
              folder(
                'engine',
                t.local +
                  ' · homr 1.0.0 · CPU' +
                  (info.engineBytes
                    ? ' · ' + Math.round(info.engineBytes / 1048576) + ' ' + t.sizeUnit
                    : ''),
                info.enginePath,
              )
            ) : (
              <p>{t.missing}</p>
            )}
            {folder('root', t.root + ' · v' + info.version, info.root)}
            {error && <p className="warn">{error}</p>}
            <footer>
              <button className="primary" onClick={close}>
                {t.done}
              </button>
            </footer>
          </>
        )}
      </dialog>
    </div>
  )
}
window.studio
  .info()
  .then((initial) => createRoot(document.getElementById('root')!).render(<App initial={initial} />))
