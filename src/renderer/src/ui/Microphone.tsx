import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Mic, MicOff, RefreshCw } from 'lucide-react'
import { calibrate, defaultProfile, type MicProfile } from '../music/micFilter'
import { listenToPiano, type InputMeter, type MicError } from '../music/microphone'
import { languages, type Lang, type Strings } from '../i18n'

export type Attack = (pitch: number, delayMs?: number) => void

function loadProfile(id: string): MicProfile {
  try {
    const profile = JSON.parse(localStorage.getItem('micProfile.' + id) || 'null')
    if (
      profile &&
      Number.isFinite(profile.sensitivity) &&
      profile.sensitivity >= 0 &&
      profile.sensitivity <= 100 &&
      (profile.calibratedLevel === undefined ||
        (Number.isFinite(profile.calibratedLevel) &&
          profile.calibratedLevel > 0 &&
          profile.calibratedLevel <= 1))
    )
      return profile
  } catch {
    // Keep the microphone usable after a damaged preference is restored.
  }
  return defaultProfile
}

export function useMicrophone(selected: boolean, session: boolean, attacks: Set<Attack>) {
  const [testing, setTesting] = useState(false)
  const [enabled, enable] = useState(false)
  const [device, setDevice] = useState<string>(() => localStorage.microphoneId || '')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [error, setError] = useState<MicError>()
  const [meter, setMeter] = useState<InputMeter>()
  const [held, setHeld] = useState(() => new Set<number>())
  const allowed = selected && (session || testing)
  useEffect(() => {
    if (!testing || !navigator.mediaDevices) return
    let live = true
    async function update() {
      try {
        const list = await navigator.mediaDevices.enumerateDevices()
        if (live)
          setDevices(
            list.filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default'),
          )
      } catch {
        if (live) setDevices([])
      }
    }
    void update()
    navigator.mediaDevices.addEventListener('devicechange', update)
    return () => {
      live = false
      navigator.mediaDevices.removeEventListener('devicechange', update)
    }
  }, [testing, meter])

  useEffect(() => {
    if (!allowed) {
      enable(false)
      setError(undefined)
      return
    }
    if (!enabled) return
    const stop = listenToPiano(device, {
      ready: (input) => {
        input.configure(loadProfile(input.id))
        setMeter(input)
      },
      change: setHeld,
      attack: (pitch, delay) => {
        for (const receive of attacks) receive(pitch, delay)
      },
      fail: (reason) => {
        setError(reason)
        enable(false)
      },
    })
    function leave() {
      stop()
      enable(false)
    }
    function visibility() {
      if (document.hidden) leave()
    }
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', visibility)
      stop()
      setHeld(new Set())
      setMeter(undefined)
    }
  }, [allowed, enabled, device, attacks])

  return {
    enabled,
    meter,
    held,
    error,
    device,
    devices,
    setTesting,
    toggle: () => {
      setError(undefined)
      enable(!enabled)
    },
    choose: (id: string) => {
      localStorage.microphoneId = id
      setError(undefined)
      setDevice(id)
    },
  }
}

type Props = { mic: ReturnType<typeof useMicrophone>; t: Strings }

export function MicrophoneButton({ mic, t }: Props) {
  const a = t.mic
  const action = mic.enabled ? a.stop : mic.error ? a.retry : a.start
  const Icon = mic.error ? RefreshCw : mic.enabled ? Mic : MicOff
  return (
    <button
      className="chip mic-toggle"
      data-ready={!!mic.meter}
      data-error={!!mic.error}
      aria-pressed={mic.enabled}
      aria-label={action}
      title={mic.error ? a[mic.error] + ' ' + action : action}
      onClick={mic.toggle}
    >
      <Icon />
      <span>
        {mic.error ? a.retry : mic.meter ? a.listening : mic.enabled ? a.connecting : a.start}
      </span>
    </button>
  )
}

function Level({ meter, label }: { meter: InputMeter; label: string }) {
  const ref = useRef<HTMLMeterElement>(null)
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (ref.current) ref.current.value = Math.sqrt(meter.read().level)
    }, 80)
    return () => window.clearInterval(timer)
  }, [meter])
  return <meter ref={ref} aria-label={label} />
}

function Sensitivity({ meter, t }: { meter: InputMeter; t: Strings }) {
  const a = t.mic
  const [profile, setProfile] = useState(() => loadProfile(meter.id))
  const [stage, setStage] = useState<'idle' | 'quiet' | 'playNotes' | 'noSignal'>('idle')
  const [seconds, setSeconds] = useState(3)
  const running = stage === 'quiet' || stage === 'playNotes'

  function save(input: MicProfile) {
    localStorage.setItem('micProfile.' + meter.id, JSON.stringify(input))
    meter.configure(input)
    setProfile(input)
    setStage('idle')
  }

  useEffect(() => {
    if (!running) return
    const quiet: number[] = []
    const piano: number[] = []
    const start = performance.now()
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - start
      const { level, confidence } = meter.read()
      if (elapsed < 3000) {
        quiet.push(level)
        setSeconds(Math.ceil((3000 - elapsed) / 1000))
      } else if (elapsed < 8000) {
        setStage('playNotes')
        setSeconds(Math.ceil((8000 - elapsed) / 1000))
        // Sample before the gate, so a quiet instrument can be calibrated.
        if (confidence >= 0.6) piano.push(level)
      } else {
        window.clearInterval(timer)
        const result = calibrate(quiet, piano)
        if (result) save(result)
        else setStage('noSignal')
      }
    }, 50)
    return () => window.clearInterval(timer)
  }, [meter, running])

  return (
    <div className="mic-tuning" data-stage={stage}>
      <div className="mic-title">
        <label htmlFor="sensitivity">{a.sensitivity}</label>
        {(profile.calibratedLevel || profile.sensitivity !== 50) && !running && (
          <button className="mic-reset" onClick={() => save(defaultProfile)}>
            {a.reset}
          </button>
        )}
      </div>
      <div className="mic-range">
        {a.lower}
        <input
          id="sensitivity"
          style={{ '--fill': profile.sensitivity + '%' } as CSSProperties}
          type="range"
          min={0}
          max={100}
          step={1}
          aria-describedby="sensitivity-help"
          disabled={running}
          value={profile.sensitivity}
          onChange={(e) => save({ ...profile, sensitivity: e.target.valueAsNumber })}
        />
        {a.higher}
      </div>
      <p id="sensitivity-help">{a.adjust}</p>
      <div className="mic-calibration">
        <p role="status" aria-live="polite">
          {running
            ? a[stage] + ' ' + seconds + ' ' + a.seconds
            : stage === 'noSignal'
              ? a.noSignal
              : profile.calibratedLevel
                ? a.calibrated
                : a.calibrationHelp}
        </p>
        <button
          id="mic-calibrate"
          className="chip"
          onClick={() => {
            setSeconds(3)
            setStage(running ? 'idle' : 'quiet')
          }}
        >
          {running ? t.cancel : profile.calibratedLevel ? a.recalibrate : a.calibrate}
        </button>
      </div>
    </div>
  )
}

function pitchLabel(pitch: number, lang: Lang) {
  const naturals = [0, 2, 4, 5, 7, 9, 11]
  const semitone = pitch % 12
  const step = naturals.findLastIndex((value) => value <= semitone)
  const sharp = naturals[step] !== semitone
  return languages[lang].noteList[step] + (sharp ? '♯' : '') + (Math.floor(pitch / 12) - 1)
}

export function MicrophoneSettings({ mic, t, lang }: Props & { lang: Lang }) {
  const a = t.mic
  const { setTesting } = mic
  useEffect(() => {
    setTesting(true)
    return () => setTesting(false)
  }, [setTesting])
  const notes = [...mic.held].sort((a, b) => a - b).map((key) => pitchLabel(key, lang))
  return (
    <>
      <label className="setting mic-device">
        {a.device}
        <select id="mic-input" value={mic.device} onChange={(e) => mic.choose(e.target.value)}>
          <option value="">{a.default}</option>
          {mic.device && !mic.devices.some((d) => d.deviceId === mic.device) && (
            <option value={mic.device}>{a.missingDevice}</option>
          )}
          {mic.devices.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || a.name + ' ' + (i + 1)}
            </option>
          ))}
        </select>
      </label>
      <div className="provider-actions">
        <span role="status">{mic.meter ? a.listening : mic.enabled ? a.connecting : a.off}</span>
        <button id="mic-enable" className={mic.enabled ? 'chip' : 'primary'} onClick={mic.toggle}>
          {mic.enabled ? <MicOff /> : <Mic />}
          {mic.enabled ? a.stop : mic.error ? a.retry : a.start}
        </button>
      </div>
      <p className="mic-session-hint">
        <Mic aria-hidden />
        {a.session}
      </p>
      {mic.error && <p role="alert">{a[mic.error]}</p>}
      {mic.meter && (
        <div className="midi-test mic-test">
          <b>{a.test}</b>
          <div>
            {a.level}
            <Level meter={mic.meter} label={a.level} />
          </div>
          <div>
            {a.pitches}
            <strong>{notes.join(' · ') || '—'}</strong>
          </div>
        </div>
      )}
      {mic.meter && <Sensitivity key={mic.meter.id} meter={mic.meter} t={t} />}
      <p>{a.accuracy}</p>
      <p>
        {mic.enabled ? a.help : a.setup} {a.privacy}
      </p>
    </>
  )
}
