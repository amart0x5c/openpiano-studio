import en from './en'
import uk from './uk'
import type { Note } from '../music/score'

export const languages = { en, uk }
export type Lang = keyof typeof languages
export type Strings = typeof en
export type Names = 'auto' | Lang
export function label(n: Note, lang: Lang) {
  const a = n.alter
  return (
    languages[lang].noteList[n.step] +
    (a === -2 ? '𝄫' : a === -1 ? '♭' : a === 1 ? '♯' : a === 2 ? '𝄪' : '')
  )
}

export function pitchLabel(pitch: number, lang: Lang) {
  const naturals = [0, 2, 4, 5, 7, 9, 11]
  const semitone = pitch % 12
  const step = naturals.findLastIndex((value) => value <= semitone)
  const sharp = naturals[step] !== semitone
  return languages[lang].noteList[step] + (sharp ? '♯' : '') + (Math.floor(pitch / 12) - 1)
}
