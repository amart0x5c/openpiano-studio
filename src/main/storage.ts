import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { readFile, writeFile, readdir, mkdir, rename } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { isAbsolute, join, resolve } from 'node:path'
import type { Entry, Piece } from '../shared/studio'

export class Library {
  readonly pointer: string
  directory: string
  constructor(readonly root: string) {
    this.pointer = join(root, 'workspace.json')
    this.directory = join(root, 'Data')
    if (existsSync(this.pointer)) {
      const { path } = JSON.parse(readFileSync(this.pointer, 'utf8'))
      this.directory = resolve(root, path)
    } else {
      mkdirSync(join(this.directory, 'Library'), { recursive: true })
    }
  }

  async use(folder: string) {
    if (!isAbsolute(folder)) throw new Error('Expected an absolute path')
    await mkdir(join(folder, 'Library'), { recursive: true })
    const tmp = this.pointer + '.new'
    const path = resolve(folder) === resolve(this.root, 'Data') ? 'Data' : folder
    await writeFile(tmp, JSON.stringify({ path }), 'utf8')
    await rename(tmp, this.pointer)
    this.directory = folder
  }

  async list(): Promise<Entry[]> {
    const folder = join(this.directory, 'Library')
    const entries: Entry[] = []
    for (const item of await readdir(folder, { withFileTypes: true })) {
      if (!item.isDirectory() || !isId(item.name)) continue
      try {
        const metadata = JSON.parse(await readFile(join(folder, item.name, 'entry.json'), 'utf8'))
        if (typeof metadata.title === 'string') entries.push({ ...metadata, id: item.name })
      } catch {
        /* Ignore incomplete entries without blocking the rest of the library. */
      }
    }
    return entries.sort((a, b) => b.date - a.date)
  }

  async load(id: string): Promise<Piece> {
    if (!isId(id)) throw new Error('Invalid library entry')
    return JSON.parse(await readFile(join(this.directory, 'Library', id, 'score.json'), 'utf8'))
  }

  async save(piece: Piece): Promise<Entry> {
    if (
      !piece.title?.trim() ||
      !piece.pages?.length ||
      !piece.pages.every((p) => typeof p.xml === 'string')
    )
      throw new Error('Invalid score')
    const entry = {
      id: randomUUID(),
      title: piece.title.trim(),
      date: Date.now(),
      pageCount: piece.pages.length,
    }
    const folder = join(this.directory, 'Library', entry.id)
    const pending = folder + '.part'
    await mkdir(pending)
    await writeFile(join(pending, 'score.json'), JSON.stringify(piece))
    await writeFile(join(pending, 'entry.json'), JSON.stringify(entry))
    await rename(pending, folder)
    return entry
  }
}
function isId(id: string) {
  return typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
}
