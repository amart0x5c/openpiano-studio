import type { Route, ProviderAction, ProviderResult } from './providers'
import type { AiSwitch, Action, Status, Request, Answer } from './ai'
// Original image coordinates. A candidate becomes a fingering only after score matching.
export type PrintedDigit = [
  x: number,
  y: number,
  finger: number,
  staffTop: number,
  staffSpace: number,
]
export type PrintedFingering = {
  // null means the learner skipped scanning. Empty page results are final.
  pages: PrintedDigit[][] | null
  enabled: boolean
  visible: boolean
}
export type PrintedAction = 'scan' | { enabled: boolean } | { visible: boolean }
export type ScorePage = { xml: string; image?: string }
export type Piece = { title: string; pages: ScorePage[] }
export type Entry = {
  id: string
  title: string
  date: number
  pageCount: number
}
export type StudioInfo = {
  root: string
  workspace: string
  engine: boolean
  enginePath: string
  assistantPath: string
  assistantBytes?: number
  engineBytes?: number
  fingeringBytes?: number
  fingeringPath: string
  locale: string
  version: string
}
export type StaffChoice = 0 | 1 | 2
export type Exercise = {
  pieceId: string
  first: number
  last: number
  tempo: number
  staff: StaffChoice
  speed?: number
  timed?: boolean
  // Omitted for a range of whole bars, including exercises from older versions.
  ids?: string[]
}
export type Activity = { seconds: number; bar: number; date: number }
export type Journal = {
  favorites?: string[]
  exercises: Exercise[]
  playback: Record<string, Activity>
}
export type FingeringKey = [
  pitch: number,
  staff: number,
  startMs: number,
  durationMs: number,
  fixed: number,
]

export interface Studio {
  update(action: import('./update').UpdateAction): Promise<import('./update').UpdateStatus>
  onUpdate(listener: (status: import('./update').UpdateStatus) => void): () => void
  ready(): void
  printedFingering(id: string, action?: PrintedAction): Promise<PrintedFingering>
  fingering(keys: FingeringKey[]): Promise<number[]>
  provider(
    action: ProviderAction,
    route: Route,
    key?: string,
    remember?: boolean,
  ): Promise<ProviderResult>
  aiPreference(key: AiSwitch, enabled: boolean): Promise<void>
  aiStatus(): Promise<Status>
  onStatus(update: (s: Status) => void): () => void
  manage(action: Action, id?: string): Promise<void>
  ask(request: Request): Promise<Answer>
  stop(id: string): Promise<void>
  reviewLog(id: string, data?: string): Promise<string>
  journal(): Promise<Journal>
  favorite(id: string, enabled: boolean): Promise<Journal>
  exercise(item: Exercise, remove: boolean): Promise<Journal>
  record(id: string, seconds: number, bar: number): Promise<void>
  info(): Promise<StudioInfo>
  list(): Promise<Entry[]>
  renamePiece(id: string, title: string): Promise<Entry>
  removePiece(id: string): Promise<Journal>
  load(id: string): Promise<Piece>
  save(piece: Piece, scanFingering?: boolean): Promise<Entry>
  recognize(image: string): Promise<string>
  cancel(): Promise<void>
  openProjectLink(
    link: 'repository' | 'releases' | 'issues' | 'amart0x5c' | 'hex-wave-ai',
  ): Promise<void>
  openFolder(which: 'workspace' | 'engine' | 'fingering' | 'assistant' | 'root'): Promise<void>
  chooseWorkspace(): Promise<StudioInfo>
}
declare global {
  interface Window {
    studio: Studio
  }
}
