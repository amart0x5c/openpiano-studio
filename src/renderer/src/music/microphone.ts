import workletUrl from '@markusstrasser/pitchplease/engine/worklet.js?url'
import wasmUrl from '@markusstrasser/pitchplease/engine/incport.wasm?url'
import pianoUrl from '@markusstrasser/pitchplease/models/piano.bin?url'
import { PianoTracker, rms, type MicProfile } from './micFilter'

export type InputMeter = {
  id: string
  read: () => { level: number; confidence: number }
  configure: (profile: MicProfile) => void
}

export type MicError = 'denied' | 'missing' | 'busy' | 'lost' | 'failed' | 'unavailable'
type Listener = {
  ready: (meter: InputMeter) => void
  fail: (reason: MicError) => void
  change: (held: Set<number>) => void
  attack: (key: number, delayMs: number) => void
}

async function bytes(url: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Cannot load piano detector')
  return response.arrayBuffer()
}

// The package's default file: loader needs Node. Read only the bundled piano
// assets in the sandboxed renderer, using the pinned PPW1 worklet format.
async function detector(context: AudioContext) {
  const [file, wasmBytes] = await Promise.all([
    bytes(pianoUrl),
    bytes(wasmUrl),
    context.audioWorklet.addModule(workletUrl),
  ])
  const view = new DataView(file)
  if (view.getUint32(0) !== 0x50505731) throw new Error('Invalid piano model')
  const size = view.getUint32(4, true)
  const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, size)))
  if (manifest.model !== 'piano' || manifest.revision !== '28bf7933b9c5')
    throw new Error('Unexpected piano model')
  const weights = file.slice((8 + size + 3) & ~3)
  const impl = WebAssembly.validate(wasmBytes) ? 'wasm' : 'js'
  return new AudioWorkletNode(context, 'pitchplease', {
    channelCount: 1,
    channelCountMode: 'explicit',
    outputChannelCount: [1],
    processorOptions: { manifest, weights, impl, wasmBytes },
  })
}

export function listenToPiano(device: string, listener: Listener) {
  let stream: MediaStream | undefined
  let context: AudioContext | undefined
  let node: AudioWorkletNode | undefined
  let timer: number | undefined
  let stopped = false
  function stop() {
    if (stopped) return
    stopped = true
    window.clearTimeout(timer)
    stream?.getTracks().forEach((track) => track.stop())
    if (node) {
      node.port.onmessage = null
      node.port.postMessage({ type: 'stop' })
      node.port.close()
      node.disconnect()
    }
    void context?.close().catch(() => {})
  }
  function fail(reason: MicError) {
    if (stopped) return
    stop()
    listener.fail(reason)
  }
  async function start() {
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode)
      return fail('unavailable')
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: device ? { exact: device } : undefined,
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      })
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ''
      if (name === 'NotAllowedError' || name === 'SecurityError') return fail('denied')
      if (name === 'NotFoundError' || name === 'OverconstrainedError') return fail('missing')
      return fail('busy')
    }
    // A late answer to the OS permission prompt must never restart capture.
    if (stopped) return stream.getTracks().forEach((track) => track.stop())
    const track = stream.getAudioTracks()[0]
    if (!track || track.readyState !== 'live') return fail('lost')
    track.onended = () => fail('lost')
    timer = window.setTimeout(() => fail('failed'), 8000)
    const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' })
    context = ctx
    const source = ctx.createMediaStreamSource(stream)
    const meter = ctx.createAnalyser()
    meter.fftSize = 2048
    const samples = new Float32Array(meter.fftSize)
    const [processor] = await Promise.all([detector(ctx), ctx.resume()])
    if (stopped) {
      processor.port.close()
      return
    }
    node = processor
    const tracker = new PianoTracker()
    let level = 0
    let confidence = 0
    let ready = false
    processor.onprocessorerror = () => fail('failed')
    processor.port.onmessage = ({ data }) => {
      if (stopped) return
      if (data.type === 'error') return fail('failed')
      if (data.type !== 'frame') return
      if (!ready) {
        window.clearTimeout(timer)
        ready = true
        const settings = track.getSettings()
        listener.ready({
          id: device || settings.deviceId || 'default',
          read: () => ({ level, confidence }),
          configure: (profile) => tracker.configure(profile),
        })
      }
      meter.getFloatTimeDomainData(samples)
      level = rms(samples)
      confidence = 0
      for (const p of data.probs) if (p > confidence) confidence = p
      tracker.step(data.probs, level, data.startedAt + data.t, ctx.currentTime, listener)
    }
    // Render silence, never monitor the microphone through the speakers.
    const mute = ctx.createGain()
    mute.gain.value = 0
    source.connect(meter).connect(processor).connect(mute).connect(ctx.destination)
  }
  void start().catch(() => fail('failed'))
  return stop
}
