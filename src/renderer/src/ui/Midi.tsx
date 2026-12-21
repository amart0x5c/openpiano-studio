import { createContext, useContext, useEffect, useState, useRef, type ReactNode } from 'react'
import { Piano, RefreshCw } from 'lucide-react'
import { MidiPerformance, silent } from '../music/midi'
import { liveNote } from '../music/sound'
import { MicrophoneSettings, useMicrophone, type Attack } from './Microphone'
import type { Strings, Lang } from '../i18n'

type Connection =
  'searching' | 'ready' | 'missing' | 'choose' | 'denied' | 'unavailable' | 'failed' | 'off'
type Input = { id: string; name: string }
function useInput(session: boolean, blocked: boolean) {
  const [acoustic, setAcoustic] = useState(() => localStorage.instrumentInput === 'mic')
  const [selection, select] = useState<string>(() => localStorage.midiInput || 'auto')
  const [monitor, listen] = useState(() => localStorage.midiSound === 'true')
  const [state, setState] = useState<Connection>('searching')
  const [inputs, setInputs] = useState<Input[]>([])
  const [active, setActive] = useState<Input>()
  const [frame, draw] = useState(silent)
  const [attempt, refresh] = useState(0)
  const attacks = useRef(new Set<Attack>()).current
  const mic = useMicrophone(acoustic && !blocked, session, attacks)
  const [performance] = useState(
    () =>
      new MidiPerformance(
        (key, v) => (localStorage.midiSound === 'true' ? liveNote(key, v) : undefined),
        draw,
        (key) => {
          // Bind each release to its own note-on, even across MIDI channels.
          const releases = Array.from(attacks, (receive) => receive(key))
          return () => {
            for (const release of releases) release?.()
          }
        },
      ),
  )
  useEffect(() => {
    let live = true
    let access: MIDIAccess | undefined
    let input: MIDIInput | undefined
    function release() {
      if (input) {
        input.onmidimessage = null
        void input.close().catch(() => {})
        input = undefined
      }
      performance.reset()
      setActive(undefined)
    }
    function update() {
      if (!live || !access) return
      const ports = Array.from(access.inputs.values()).filter((port) => port.state === 'connected')
      setInputs(
        ports.map((port) => ({ id: port.id, name: port.name || port.manufacturer || port.id })),
      )
      const chosen =
        selection === 'auto'
          ? ports.length === 1
            ? ports[0]
            : undefined
          : ports.find((item) => item.id === selection)
      if (chosen && chosen === input) return
      release()
      if (!chosen) {
        setState(selection === 'auto' && ports.length > 1 ? 'choose' : 'missing')
        return
      }
      input = chosen
      setState('searching')
      void chosen
        .open()
        .then(() => {
          if (!live || chosen !== input) return
          chosen.onmidimessage = (event) => {
            if (event.data) performance.input(event.data)
          }
          setActive({ id: chosen.id, name: chosen.name || chosen.manufacturer || chosen.id })
          setState('ready')
        })
        .catch(() => {
          if (live && input === chosen) setState('failed')
        })
    }
    if (acoustic || selection === 'off') {
      setState('off')
      return
    }
    if (!navigator.requestMIDIAccess) {
      setState('unavailable')
      return
    }
    setState('searching')
    void navigator
      .requestMIDIAccess({ sysex: false })
      .then((midi) => {
        if (!live) return
        access = midi
        access.onstatechange = update
        update()
      })
      .catch((err) => {
        if (live)
          setState(['NotAllowedError', 'SecurityError'].includes(err.name) ? 'denied' : 'failed')
      })
    const reset = () => performance.reset()
    window.addEventListener('blur', reset)
    window.addEventListener('pagehide', reset)
    return () => {
      live = false
      if (access) access.onstatechange = null
      window.removeEventListener('blur', reset)
      window.removeEventListener('pagehide', reset)
      release()
    }
  }, [selection, attempt, performance, acoustic])
  return {
    attacks,
    inputs,
    active,
    state,
    frame: acoustic ? { ...silent, held: mic.held } : frame,
    acoustic,
    mic,
    source: (value: boolean) => {
      localStorage.instrumentInput = value ? 'mic' : 'midi'
      setAcoustic(value)
    },
    selection,
    monitor,
    choose: (id: string) => {
      localStorage.midiInput = id
      select(id)
    },
    sound: (on: boolean) => {
      performance.reset()
      localStorage.midiSound = String(on)
      listen(on)
    },
    retry: () => refresh((n) => n + 1),
    reset: () => performance.reset(),
  }
}
const Context = createContext<ReturnType<typeof useInput> | null>(null)
export function MidiInput({
  children,
  session,
  blocked,
}: {
  children: ReactNode
  session: boolean
  blocked: boolean
}) {
  const input = useInput(session, blocked)
  return <Context.Provider value={input}>{children}</Context.Provider>
}
export function useMidi() {
  return useContext(Context)!
}
export function MidiBadge({ t }: { t: Strings }) {
  const { active, state, frame } = useMidi()
  const connected = useRef(false)
  if (active) connected.current = true
  if (state === 'off') connected.current = false
  if (state === 'off' || (!connected.current && !active && state !== 'choose')) return null
  return (
    <span className="midi-badge" title={active?.name ?? t.input[state]}>
      <Piano />
      {active ? active.name : t.input[state]}
      {frame.pedal ? ' · ' + t.input.pedal : ''}
    </span>
  )
}
export function MidiSettings({ t, lang }: { t: Strings; lang: Lang }) {
  const m = useMidi()
  return (
    <div className="midi-settings">
      <div className="provider-tabs input-source">
        <button data-input="midi" aria-pressed={!m.acoustic} onClick={() => m.source(false)}>
          {t.mic.keyboard}
        </button>
        <button data-input="mic" aria-pressed={m.acoustic} onClick={() => m.source(true)}>
          {t.mic.name}
        </button>
      </div>
      <p className="input-explanation">{m.acoustic ? t.mic.selected : t.mic.midiSelected}</p>
      {m.acoustic ? <MicrophoneSettings mic={m.mic} t={t} lang={lang} /> : <MidiOptions t={t} />}
    </div>
  )
}
function MidiOptions({ t }: { t: Strings }) {
  const m = useMidi(),
    a = t.input
  const pitches = Array.from(m.frame.held).sort((a, b) => a - b)
  return (
    <div className="midi-settings">
      <label className="setting">
        {a.device}
        <select id="midi-input" value={m.selection} onChange={(e) => m.choose(e.target.value)}>
          <option value="auto">{a.auto}</option>
          {m.selection !== 'auto' &&
            m.selection !== 'off' &&
            !m.inputs.some((item) => item.id === m.selection) && (
              <option value={m.selection}>{a.disconnected}</option>
            )}
          {m.inputs.map((item, i) => (
            <option value={item.id} key={item.id}>
              {item.name}
              {m.inputs.some((n) => n.id !== item.id && n.name === item.name)
                ? ' · ' + (i + 1)
                : ''}
            </option>
          ))}
          <option value="off">{a.off}</option>
        </select>
      </label>
      <div className="provider-actions">
        <span role="status">
          {a[m.state]} {m.active?.name}
        </span>
        {m.state !== 'off' && (
          <button className="chip" onClick={m.retry}>
            <RefreshCw />
            {a.refresh}
          </button>
        )}
      </div>
      {(m.state === 'missing' || m.state === 'choose') && <p>{a.help}</p>}
      <div className="midi-control">
        <label className="setting">
          {a.sound}
          <input
            id="midi-sound"
            type="checkbox"
            role="switch"
            aria-describedby="midi-sound-help"
            checked={m.monitor}
            onChange={(e) => m.sound(e.target.checked)}
          />
        </label>
        <p id="midi-sound-help">{a.soundHelp}</p>
      </div>
      {m.active && (
        <>
          <div className="midi-test">
            <b>{a.test}</b>
            <div>
              {a.pitch} <strong>{pitches.join(', ') || '—'}</strong>
            </div>
            <div>
              {a.velocity} <strong>{m.frame.velocity || '—'}</strong>
            </div>
            <div>
              {a.pedal} <strong>{m.frame.pedal ? a.down : a.up}</strong>
            </div>
          </div>
          <div className="midi-control">
            <button className="chip" onClick={m.reset} aria-describedby="midi-reset-help">
              {a.stop}
            </button>
            <p id="midi-reset-help">{a.stopHelp}</p>
          </div>
        </>
      )}
    </div>
  )
}
