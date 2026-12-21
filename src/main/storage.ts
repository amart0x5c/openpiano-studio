import { prepareWorkspace } from './update/workspace'
import { mkdirSync, readFileSync, existsSync } from 'node:fs'
import { readFile, writeFile, readdir, mkdir, rename, lstat, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { isAbsolute, join, resolve } from 'node:path'
import type {
  Entry,
  Piece,
  Journal,
  Exercise,
  PrintedAction,
  PrintedDigit,
  PrintedFingering,
  ScorePage,
} from '../shared/studio'
import { playbackSpeeds, sameExercise } from '../shared/exercises'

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
    prepareWorkspace(folder)
    await mkdir(join(folder, 'Library'), { recursive: true })
    const tmp = this.pointer + '.new'
    const path = resolve(folder) === resolve(this.root, 'Data') ? 'Data' : folder
    await writeFile(tmp, JSON.stringify({ path }), 'utf8')
    await rename(tmp, this.pointer)
    this.directory = folder
  }

  private writes: Promise<void> = Promise.resolve()

  private enqueue<T>(operation: () => Promise<T>) {
    const task = this.writes.then(operation)
    this.writes = task.then(
      () => {},
      () => {},
    )
    return task
  }

  private async readJournal(path: string): Promise<Journal> {
    try {
      const data = JSON.parse(await readFile(path, 'utf8'))
      if (!Array.isArray(data.exercises) || !data.playback || typeof data.playback !== 'object')
        throw Error('Unreadable progress')
      if (data.favorites !== undefined && !Array.isArray(data.favorites))
        throw Error('Unreadable favorites')
      return data
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { exercises: [], playback: {} }
      throw error
    }
  }

  async journal() {
    const path = join(this.directory, 'Progress', 'practice.json')
    await this.writes
    return this.readJournal(path)
  }

  // Serialize playback checkpoints and exercise edits. Bind each write to the
  // workspace in use when it was requested, even if the user switches folders.
  private async writeJournal(dir: string, data: Journal) {
    const path = join(dir, 'practice.json')
    await mkdir(dir, { recursive: true })
    await writeFile(path + '.new', JSON.stringify(data), 'utf8')
    await rename(path + '.new', path)
  }

  private update(id: string, mutate: (j: Journal) => void) {
    const root = this.directory
    return this.enqueue(async () => {
      const dir = join(root, 'Progress')
      const data = await this.readJournal(join(dir, 'practice.json'))
      // A final playback checkpoint may arrive after the piece was removed.
      if (id !== 'demo' && !existsSync(join(root, 'Library', id, 'entry.json'))) return data
      mutate(data)
      await this.writeJournal(dir, data)
      return data
    })
  }

  async record(id: string, seconds: number, bar: number) {
    if (
      (!isId(id) && id !== 'demo') ||
      !Number.isFinite(seconds) ||
      seconds <= 0 ||
      !Number.isInteger(bar) ||
      bar < 1
    )
      throw Error('Invalid activity')
    await this.update(id, (data) => {
      data.playback[id] = {
        seconds: (data.playback[id]?.seconds ?? 0) + seconds,
        bar,
        date: Date.now(),
      }
    })
  }

  favorite(id: string, enabled: boolean) {
    if ((!isId(id) && id !== 'demo') || typeof enabled !== 'boolean')
      throw Error('Invalid favorite')
    return this.update(id, (journal) => {
      const favorites = new Set(journal.favorites)
      if (enabled) favorites.add(id)
      else favorites.delete(id)
      journal.favorites = [...favorites]
    })
  }

  exercise(item: Exercise, remove: boolean) {
    const { pieceId, first, last, tempo, staff, speed = 1, timed = false, ids } = item
    if (
      (!isId(pieceId) && pieceId !== 'demo') ||
      ![first, last, tempo].every(Number.isInteger) ||
      first < 1 ||
      last < first ||
      tempo < 25 ||
      tempo > 240 ||
      ![0, 1, 2].includes(staff) ||
      !playbackSpeeds.includes(speed) ||
      typeof timed !== 'boolean' ||
      (ids !== undefined &&
        (!Array.isArray(ids) ||
          !ids.length ||
          !ids.every((id) => typeof id === 'string' && /^op-(?:rest-)?\d+-\d+$/.test(id)) ||
          !ids.some((id) => !id.startsWith('op-rest-'))))
    )
      throw Error('Invalid exercise')
    const exercise: Exercise = { pieceId, first, last, tempo, staff }
    if (timed) exercise.timed = true
    if (speed !== 1) exercise.speed = speed
    if (ids) exercise.ids = [...new Set(ids)].sort()
    return this.update(pieceId, (data) => {
      data.exercises = data.exercises.filter((x) => !sameExercise(x, exercise))
      if (!remove) data.exercises.unshift(exercise)
    })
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

  async renamePiece(id: string, title: string): Promise<Entry> {
    if (
      !isId(id) ||
      typeof title !== 'string' ||
      !title.trim() ||
      title.trim().length > 200 ||
      /[\u0000-\u001f]/.test(title)
    )
      throw Error('Invalid library title')
    const library = join(this.directory, 'Library')
    const folder = join(library, id)
    return this.enqueue(async () => {
      const path = join(folder, 'entry.json')
      if (
        !(await lstat(library)).isDirectory() ||
        !(await lstat(folder)).isDirectory() ||
        !(await lstat(path)).isFile()
      )
        throw Error('Unexpected library path')
      const entry: Entry = JSON.parse(await readFile(path, 'utf8'))
      if (entry.id !== id) throw Error('Mismatched library entry')
      entry.title = title.trim()
      // Only metadata changes. A large score and its review stay untouched.
      const pending = path + '.new'
      await writeFile(pending, JSON.stringify(entry), { flag: 'wx' })
      try {
        await rename(pending, path)
      } catch (error) {
        await rm(pending, { force: true })
        throw error
      }
      return entry
    })
  }

  async remove(id: string) {
    if (!isId(id)) throw Error('Invalid library entry')
    const library = join(this.directory, 'Library')
    const progress = join(this.directory, 'Progress')
    const folder = join(library, id)
    return this.enqueue(async () => {
      // Only remove a managed copy. Reject junctions and unexpected user files.
      if (!(await lstat(library)).isDirectory() || !(await lstat(folder)).isDirectory())
        throw Error('Unexpected library path')
      const files = await readdir(folder, { withFileTypes: true })
      const known = [
        'entry.json',
        'entry.json.new',
        'score.json',
        'review.json',
        'review.json.new',
        'fingering.json',
        'fingering.json.new',
      ]
      if (files.some((file) => !file.isFile() || !known.includes(file.name)))
        throw Error('Unexpected files in library entry')
      const entry = JSON.parse(await readFile(join(folder, 'entry.json'), 'utf8'))
      if (entry.id !== id) throw Error('Mismatched library entry')
      const journal = await this.readJournal(join(progress, 'practice.json'))
      const next = {
        ...journal,
        playback: { ...journal.playback },
        exercises: journal.exercises.filter((item) => item.pieceId !== id),
      }
      delete next.playback[id]
      const favorite = journal.favorites?.includes(id)
      if (favorite) next.favorites = journal.favorites?.filter((item) => item !== id)
      const changed =
        favorite || !!journal.playback[id] || next.exercises.length !== journal.exercises.length
      const pending = join(library, id + '.' + randomUUID() + '.deleting')
      await rename(folder, pending)
      try {
        if (changed) await this.writeJournal(progress, next)
        await rm(pending, { recursive: true, maxRetries: 3 })
      } catch (error) {
        await rename(pending, folder)
        if (changed) await this.writeJournal(progress, journal)
        throw error
      }
      return next
    })
  }

  // Both empty and positive results are cached. Never hold the library write
  // queue during OCR or alter the imported images and MusicXML.
  async printedFingering(
    id: string,
    scan: (pages: ScorePage[]) => Promise<PrintedDigit[][]>,
    action?: PrintedAction,
  ): Promise<PrintedFingering> {
    if (!isId(id)) throw Error('Invalid fingering request')
    const folder = join(this.directory, 'Library', id)
    const path = join(folder, 'fingering.json')
    const read = async (): Promise<PrintedFingering> => {
      const data = JSON.parse(await readFile(path, 'utf8'))
      if (
        typeof data?.enabled !== 'boolean' ||
        (data.visible !== undefined && typeof data.visible !== 'boolean') ||
        (data.pages !== null && !validDigits(data.pages))
      )
        throw Error('Invalid fingering data')
      // Entries from 0.6.1 only stored the choice for animated hands.
      return { pages: data.pages, enabled: data.enabled, visible: data.visible ?? true }
    }
    const write = async (data: PrintedFingering) => {
      await writeFile(path + '.new', JSON.stringify(data), 'utf8')
      await rename(path + '.new', path)
      return data
    }
    if (action !== undefined && action !== 'scan') {
      if (!action || typeof action !== 'object' || Object.keys(action).length !== 1)
        throw Error('Invalid fingering change')
      return this.enqueue(async () => {
        const data = await read()
        if ('enabled' in action && typeof action.enabled === 'boolean')
          data.enabled = action.enabled
        else if ('visible' in action && typeof action.visible === 'boolean')
          data.visible = action.visible
        else throw Error('Invalid fingering change')
        return write(data)
      })
    }
    const root = this.directory
    await this.writes
    if (existsSync(path)) {
      const saved = await read()
      if (saved.pages !== null || action !== 'scan') return saved
    }
    if (this.directory !== root) throw Error('Workspace changed')
    const piece = await this.load(id)
    const images = piece.pages.some((page) => page.image)
    // MusicXML already has its own markings. Only their visibility needs saving.
    const pages = images ? await scan(piece.pages) : []
    if (!validDigits(pages) || (images && pages.length !== piece.pages.length))
      throw Error('Invalid OCR output')
    return this.enqueue(async () => {
      if (existsSync(path)) {
        const saved = await read()
        return saved.pages === null ? write({ ...saved, pages }) : saved
      }
      return write({ pages, enabled: false, visible: true })
    })
  }

  // Keep review decisions beside the source. Never rewrite the imported score.
  async reviewLog(id: string, data?: string) {
    if (!isId(id)) throw Error('Invalid library entry')
    const path = join(this.directory, 'Library', id, 'review.json')
    if (data === undefined) return existsSync(path) ? readFile(path, 'utf8') : ''
    if (typeof data !== 'string' || data.length > 2_000_000) throw Error('Invalid review')
    await this.enqueue(async () => {
      await writeFile(path + '.new', data, 'utf8')
      await rename(path + '.new', path)
    })
    return data
  }

  async load(id: string): Promise<Piece> {
    if (!isId(id)) throw new Error('Invalid library entry')
    const folder = join(this.directory, 'Library', id)
    await this.writes
    const [score, metadata] = await Promise.all([
      readFile(join(folder, 'score.json'), 'utf8'),
      readFile(join(folder, 'entry.json'), 'utf8'),
    ])
    const entry: Entry = JSON.parse(metadata)
    if (entry.id !== id || typeof entry.title !== 'string') throw Error('Invalid library entry')
    return { ...JSON.parse(score), title: entry.title }
  }

  async save(piece: Piece, scanFingering = true): Promise<Entry> {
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
    if (scanFingering === false && piece.pages.some((page) => page.image)) {
      const skipped: PrintedFingering = { pages: null, enabled: false, visible: true }
      await writeFile(join(pending, 'fingering.json'), JSON.stringify(skipped))
    }
    await writeFile(join(pending, 'entry.json'), JSON.stringify(entry))
    await rename(pending, folder)
    return entry
  }
}
function isId(id: string) {
  return typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)
}

function validDigits(pages: PrintedDigit[][]) {
  return (
    Array.isArray(pages) &&
    pages.length <= 50 &&
    pages.every(
      (page) =>
        Array.isArray(page) &&
        page.length <= 1800 &&
        page.every(
          (d) =>
            Array.isArray(d) &&
            d.length === 5 &&
            d.every(Number.isFinite) &&
            Number.isInteger(d[2]) &&
            d[2] >= 1 &&
            d[2] <= 5 &&
            d[4] > 0,
        ),
    )
  )
}
