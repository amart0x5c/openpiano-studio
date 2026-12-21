// A MIDI pitch can sound on several channels. A pedal belongs to just one channel.
export type MidiFrame = {
  held: Set<number>
  sustained: Set<number>
  pedal: boolean
  velocity: number
}
export const silent: MidiFrame = {
  held: new Set(),
  sustained: new Set(),
  pedal: false,
  velocity: 0,
}
type Voice = { down: boolean; release?: () => void; keyUp?: () => void }
export class MidiPerformance {
  private voices = new Map<number, Voice>()
  private pedal = new Set<number>()
  private velocity = 0
  constructor(
    private play: (pitch: number, velocity: number) => (() => void) | undefined,
    private draw: (frame: MidiFrame) => void,
    private keyDown?: (pitch: number) => () => void,
  ) {}

  // Note-off ends the physical hold even while the damper pedal sustains audio.
  private lift(voice: Voice) {
    if (!voice.down) return
    voice.down = false
    voice.keyUp?.()
    voice.keyUp = undefined
  }
  private stop(id: number) {
    const voice = this.voices.get(id)
    if (!voice) return
    this.lift(voice)
    voice.release?.()
    this.voices.delete(id)
  }
  reset() {
    for (const id of this.voices.keys()) this.stop(id)
    this.pedal.clear()
    this.velocity = 0
    this.draw(silent)
  }
  input(data: Uint8Array) {
    const [status, pitch, value] = data
    if (status === 0xff) {
      this.reset()
      return
    }
    if (data.length !== 3 || pitch > 127 || value > 127) return
    const command = status & 0xf0,
      channel = status & 15
    const id = channel * 128 + pitch
    if (command === 0x90 && value > 0) {
      this.stop(id)
      this.velocity = value
      this.voices.set(id, {
        down: true,
        keyUp: this.keyDown?.(pitch),
        release: this.play(pitch, value),
      })
    } else if (command === 0x80 || command === 0x90) {
      const voice = this.voices.get(id)
      if (!voice) return
      this.lift(voice)
      if (!this.pedal.has(channel)) this.stop(id)
    } else if (command === 0xb0 && [64, 120, 121, 123].includes(pitch)) {
      if (pitch === 64 && value >= 64) this.pedal.add(channel)
      else if (pitch !== 123) this.pedal.delete(channel)
      for (const [key, voice] of this.voices) {
        if (key >> 7 !== channel) continue
        if (pitch === 123) this.lift(voice)
        if (pitch === 120 || (!voice.down && !this.pedal.has(channel))) this.stop(key)
      }
    } else return
    const held = new Set<number>(),
      sustained = new Set<number>()
    for (const [key, voice] of this.voices) (voice.down ? held : sustained).add(key % 128)
    this.draw({ held, sustained, pedal: !!this.pedal.size, velocity: this.velocity })
  }
}
