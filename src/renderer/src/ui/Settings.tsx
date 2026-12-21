import { UpdatePanel, type UpdateControl } from './Updates'
import { Mark } from './Mark'
import { MidiSettings } from './Midi'
import { ProviderEditor } from './Providers'
import type { Role } from '../../../shared/providers'
import { ModelSummary } from './Models'
import { useState, type ReactNode } from 'react'
import {
  SlidersHorizontal,
  Piano,
  Mic,
  MessageCircle,
  Volume2,
  FolderOpen,
  Boxes,
  ScrollText,
  Info,
  ExternalLink,
  Play,
  AudioLines,
  ScanLine,
  Hand,
  Check,
} from 'lucide-react'
import { defaultInstruction, maxInstructionLength } from '../../../shared/ai'
import type { StudioInfo, StaffChoice } from '../../../shared/studio'
import { languages, type Lang, type Names, type Strings } from '../i18n'
import { defaultClickVolume, preview } from '../music/sound'

export type Preferences = {
  names: Names
  labels: boolean
  keys: boolean
  showHands: boolean
  handSide: StaffChoice
  handNumbers: boolean
  noteFingers: boolean
  handTransparency: number
  metronome: boolean
  continuousClick: boolean
  metronomeVolume: number
  volume: number
  reopenLast: boolean
  computerKeys: boolean
  keyLetters: boolean
  compact: boolean
}

function loadMetronomeVolume() {
  const saved = Number(localStorage.metronomeVolume)
  if (saved >= 0 && saved <= 1) return saved

  // Earlier previews boosted the last quarter of the slider. Match their
  // saved gain to the nearest whole percent until the user sets a new level.
  const previous = Number(localStorage.clickVolume)
  if (!(previous >= 0 && previous <= 1)) return defaultClickVolume
  const percent = Math.round(previous * 100)
  const boosted = percent + 4 * Math.max(0, percent - 75)
  return Math.round(boosted / 2) / 100
}

export function loadPreferences(): Preferences {
  const name = localStorage.names
  const vol = Number(localStorage.volume)
  return {
    names: name === 'uk' || name === 'en' ? name : 'auto',
    labels: localStorage.labels !== 'false',
    keys: localStorage.keys !== 'false',
    showHands: localStorage.showHands === 'true',
    handSide: localStorage.handSide === '1' ? 1 : localStorage.handSide === '2' ? 2 : 0,
    handNumbers: localStorage.handNumbers !== 'false',
    noteFingers: localStorage.noteFingers === 'true',
    handTransparency: Math.min(90, Math.max(0, Number(localStorage.handTransparency ?? 15) || 0)),
    metronome: localStorage.metronome === 'true',
    continuousClick: localStorage.continuousClick === 'true',
    metronomeVolume: loadMetronomeVolume(),
    volume: Number.isFinite(vol) && vol >= 0 && vol <= 1 ? vol : 0.7,
    reopenLast: localStorage.reopenLast !== 'false',
    computerKeys: localStorage.computerKeys !== 'false',
    keyLetters: localStorage.keyLetters !== 'false',
    compact: localStorage.compact === 'true',
  }
}
export type Configure = (changes: Partial<Preferences>) => void
type Props = {
  updates: UpdateControl
  about: boolean
  setAbout: (active: boolean) => void
  noteLang: Lang
  providerRole?: Role
  openModels: (backLabel: string) => void
  info: StudioInfo
  t: Strings
  language: ReactNode
  prefs: Preferences
  configure: Configure
  changeWorkspace: () => void
  onError: () => void
}
const sections = [
  ['general', SlidersHorizontal],
  ['sound', Volume2],
  ['midi', Piano],
  ['assistant', MessageCircle],
  ['folders', FolderOpen],
  ['components', Boxes],
  ['credits', ScrollText],
  ['about', Info],
] as const

export function Settings({
  updates,
  about,
  setAbout,
  noteLang,
  openModels,
  providerRole,
  info,
  t,
  language,
  prefs,
  configure,
  changeWorkspace,
  onError,
}: Props) {
  const [selected, select] = useState<(typeof sections)[number][0]>(
    providerRole ? 'assistant' : 'general',
  )
  const section = about ? 'about' : selected
  function pick(key: typeof selected) {
    setAbout(key === 'about')
    select(key)
  }
  const [saved, setSaved] = useState(
    () => localStorage.getItem('instruction') || defaultInstruction,
  )
  const [draft, setDraft] = useState(saved)
  function saveInstruction(value: string) {
    if (value === defaultInstruction) localStorage.removeItem('instruction')
    else localStorage.setItem('instruction', value)
    setSaved(value)
    setDraft(value)
  }
  function folder(
    which: 'root' | 'workspace' | 'engine' | 'fingering' | 'assistant',
    title: string,
    path: string,
  ) {
    return (
      <div className="folder">
        <div>
          <strong>{title}</strong>
          <span>{path}</span>
        </div>
        <button title={t.browse} onClick={() => window.studio.openFolder(which).catch(onError)}>
          <FolderOpen />
        </button>
      </div>
    )
  }
  function toggle(
    key: 'computerKeys' | 'keyLetters' | 'keys' | 'labels' | 'metronome' | 'reopenLast',
    name: string,
  ) {
    return (
      <label className="setting">
        {name}
        <input
          type="checkbox"
          data-pref={key}
          role="switch"
          checked={prefs[key]}
          onChange={(e) => configure({ [key]: e.target.checked })}
        />
      </label>
    )
  }
  return (
    <main className="page-content settings">
      <h1>{t.settings}</h1>
      <p>{t.generalHint}</p>
      <div className="settings-grid">
        <div className="categories">
          {sections.map(([key, Icon]) => (
            <button
              key={key}
              data-section={key}
              aria-pressed={section === key}
              onClick={() => pick(key)}
            >
              <Icon />
              {key === 'assistant' ? t.ai.title : t[key]}
            </button>
          ))}
        </div>
        <section className="card">
          <h2>{section === 'assistant' ? t.ai.title : t[section]}</h2>
          {section === 'general' && (
            <>
              {language}
              <label className="setting">
                {t.names}
                <select
                  id="notation"
                  value={prefs.names}
                  onChange={(e) => configure({ names: e.target.value as Names })}
                >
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
              {toggle('reopenLast', t.reopenLast)}
              {toggle('labels', t.appearance)}
              {toggle('keys', t.displayKeys)}
              <hr />
              {toggle('computerKeys', t.coach.computer)}
              {prefs.computerKeys && (
                <>
                  <p className="keyboard-help">{t.coach.keyboardHelp}</p>
                  {toggle('keyLetters', t.coach.letters)}
                </>
              )}
            </>
          )}
          {section === 'assistant' && (
            <ProviderEditor
              t={t}
              openModels={() => openModels(t.ai.backToAI)}
              focusReview={providerRole === 'review'}
            >
              <div className="instruction-editor">
                <label htmlFor="chat-instruction">{t.chatInstruction}</label>
                <p>{t.instructionHelp}</p>
                <textarea
                  id="chat-instruction"
                  spellCheck={false}
                  value={draft}
                  maxLength={maxInstructionLength}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <footer>
                  <span>
                    {draft.length} / {maxInstructionLength}
                  </span>
                  <button
                    className="chip"
                    onClick={() => saveInstruction(defaultInstruction)}
                    disabled={saved === defaultInstruction && draft === saved}
                  >
                    {t.restoreInstruction}
                  </button>
                  <button
                    className="primary"
                    onClick={() => saveInstruction(draft.trim())}
                    disabled={!draft.trim() || draft.trim() === saved}
                  >
                    {t.saveChanges}
                  </button>
                </footer>
              </div>
            </ProviderEditor>
          )}
          {section === 'midi' && <MidiSettings t={t} lang={noteLang} />}
          {section === 'sound' && (
            <>
              <div className="setting">
                <div>
                  <strong>{t.pianoSound}</strong>
                  <p>{t.synth}</p>
                </div>
                <button className="chip" onClick={() => preview([48, 55, 60, 64])}>
                  <Play />
                  {t.preview}
                </button>
              </div>
              <hr />
              <label className="setting">
                {t.volume}
                <div className="slider">
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={Math.round(prefs.volume * 100)}
                    style={
                      {
                        '--fill': prefs.volume * 100 + '%',
                      } as React.CSSProperties
                    }
                    onChange={(e) => configure({ volume: +e.target.value / 100 })}
                  />
                  <b>{Math.round(prefs.volume * 100)}%</b>
                </div>
              </label>
              {toggle('metronome', t.click)}
            </>
          )}
          {section === 'folders' && (
            <>
              {folder('workspace', t.work, info.workspace)}
              <p>{t.folderInfo}</p>
              <button className="chip" onClick={changeWorkspace}>
                {t.choose}
              </button>
              <hr />
              {folder('root', t.root, info.root)}
            </>
          )}
          {section === 'components' && (
            <>
              <ModelSummary t={t.ai} openModels={() => openModels(t.ai.backToComponents)} />
              <hr />
              <div className="component">
                <MessageCircle />
                <strong>{t.ai.runtime}</strong>
              </div>
              {folder(
                'assistant',
                'llama.cpp · b13525' +
                  (info.assistantBytes
                    ? ' · ' + Math.round(info.assistantBytes / 1048576) + ' ' + t.sizeUnit
                    : ''),
                info.assistantPath,
              )}
              <hr />
              <div className="component">
                <ScanLine />
                <div>
                  <strong>{t.local}</strong>
                  <p>{info.engine ? t.packHint : t.missing}</p>
                </div>
              </div>
              {info.engine &&
                folder(
                  'engine',
                  'homr 1.0.0 · CPU' +
                    (info.engineBytes
                      ? ' · ' + Math.round(info.engineBytes / 1048576) + ' ' + t.sizeUnit
                      : ''),
                  info.enginePath,
                )}
              <hr />
              <div className="component">
                <Hand />
                <strong>{t.fingering.component}</strong>
              </div>
              {folder(
                'fingering',
                'Lumikey 0.3.0 · CPU' +
                  (info.fingeringBytes
                    ? ' · ' + Math.round(info.fingeringBytes / 1048576) + ' ' + t.sizeUnit
                    : ''),
                info.fingeringPath,
              )}
              <hr />
              <div className="component">
                <Mic />
                <div>
                  <strong>{t.mic.name}</strong>
                  <p>PitchPlease 3.2.0 · CPU · 619 KiB</p>
                </div>
                <span>
                  <Check />
                  {t.bundled}
                </span>
              </div>
              <hr />
              <div className="component">
                <AudioLines />
                <strong>{t.pianoSound}</strong>
                <span>
                  <Check />
                  {t.bundled}
                </span>
              </div>
            </>
          )}
          {section === 'about' && (
            <div className="about-studio">
              <div className="about-title">
                <Mark />
                <div>
                  <strong>OpenPiano Studio</strong>
                  <p>
                    {t.version} {info.version} · AGPL-3.0-only
                  </p>
                </div>
              </div>
              <UpdatePanel t={t.update} updates={updates} />
              <p>{t.aboutText}</p>
              <div className="about-authors">
                {t.developers}
                {(['amart0x5c', 'hex-wave-ai'] as const).map((author) => (
                  <button
                    key={author}
                    onClick={() => window.studio.openProjectLink(author).catch(onError)}
                  >
                    @{author}
                  </button>
                ))}
              </div>
              <div className="about-links">
                {(
                  [
                    ['repository', 'GitHub'],
                    ['releases', t.releases],
                    ['issues', t.reportIssue],
                  ] as const
                ).map(([id, title]) => (
                  <button key={id} onClick={() => window.studio.openProjectLink(id).catch(onError)}>
                    {title} <ExternalLink />
                  </button>
                ))}
                <button onClick={() => pick('credits')}>
                  <ScrollText /> {t.credits}
                </button>
              </div>
            </div>
          )}
          {section === 'credits' && (
            <div className="notices">
              <strong>OpenPiano Studio · {info.version}</strong>
              <hr />
              <p>Uses homr (https://github.com/liebharc/homr), licensed under AGPL-3.0</p>
              <p>
                homr model weights by the homr contributors · CC BY-SA 4.0
                <br />
                https://creativecommons.org/licenses/by-sa/4.0/
              </p>
              <p>RapidOCR · PaddleOCR · Apache-2.0</p>
              <p>llama.cpp b13525 · MIT · Components/Assistant/LICENSE*</p>
              <p>Google Gemma 4 · ggml-org · Mistral AI Ministral 3 · Apache-2.0</p>
              <p>PitchPlease 3.2.0 · Markus Strasser · MIT · Licenses/pitchplease.txt</p>
              <p>Verovio · LGPL-3.0-only</p>
              <p>Godot XR Tools · Miodrag Sejic · CC0 1.0</p>
              <p>Three.js r180 · Lumikey 0.3.0 · MIT</p>
              <p>Electron · React · fflate · ONNX Runtime · MIT</p>
              <p>PDF.js · DOMPurify · Apache-2.0</p>
              <p>Lucide · ISC</p>
              <p>Manrope · Source Serif 4 · OFL-1.1</p>
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
