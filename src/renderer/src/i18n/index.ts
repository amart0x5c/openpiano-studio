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
