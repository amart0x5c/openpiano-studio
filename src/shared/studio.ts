export type ScorePage = { xml: string; image?: string }
export type Piece = { title: string; pages: ScorePage[] }
export type Entry = { id: string; title: string; date: number; pageCount: number }
export type StudioInfo = {
  root: string
  workspace: string
  engine: boolean
  enginePath: string
  engineBytes?: number
  locale: string
  version: string
}
export interface Studio {
  info(): Promise<StudioInfo>
  list(): Promise<Entry[]>
  load(id: string): Promise<Piece>
  save(piece: Piece): Promise<Entry>
  recognize(image: string): Promise<string>
  cancel(): Promise<void>
  openFolder(which: 'workspace' | 'engine' | 'root'): Promise<void>
  chooseWorkspace(): Promise<StudioInfo>
}
declare global {
  interface Window {
    studio: Studio
  }
}
