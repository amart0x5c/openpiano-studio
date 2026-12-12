import { createHash } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
  renameSync,
} from 'node:fs'
import { open, rename, statfs, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { migrateModels } from './modelFiles'
import { available, probeGpu } from './hardware'
import { recommend } from '../shared/resources'
import {
  aiSwitches,
  type AiSwitch,
  models,
  url,
  type Status,
  type Model,
  type ModelFile,
  type Action,
} from '../shared/ai'

function size(path: string) {
  return statSync(path, { throwIfNoEntry: false })?.size ?? 0
}
export class ModelStore {
  readonly folder: string
  readonly status: Status
  private settings: string
  private op?: AbortController
  private restoring = ''
  private last = 0
  private probed = 0
  constructor(
    root: string,
    readonly executable: string,
    private send: (state: Status) => void,
    private reset: () => void,
  ) {
    this.folder = join(root, 'Models')
    mkdirSync(this.folder, { recursive: true })
    this.settings = join(root, 'Runtime', 'assistant.json')
    let prefs: Partial<Status> = {}
    try {
      prefs = JSON.parse(readFileSync(this.settings, 'utf8'))
    } catch {
      /* First run. */
    }
    this.status = {
      folder: this.folder,
      legacyFiles: migrateModels(this.folder),
      runtime: existsSync(executable),
      revisions: prefs.revisions ?? {},
      files: {},
      active: '',
      cpu: prefs.cpu === true,
      enabled: prefs.enabled !== false,
      chatEnabled: prefs.chatEnabled !== false,
      reviewEnabled: prefs.reviewEnabled !== false,
      autoReview: prefs.autoReview !== false,
      resources: available(this.folder),
      recommended: '',
    }
    this.snapshot()
    if (prefs.active && models.some((m) => m.id === prefs.active && stateMatches(m))) {
      this.restoring = prefs.active
      void this.manage('use', prefs.active).finally(() => {
        this.restoring = ''
      })
    }
    function stateMatches(m: Model) {
      return !prefs.revisions?.[m.id] || prefs.revisions[m.id] === m.revision
    }
  }
  private inspect() {
    for (const m of models)
      for (const f of m.files) {
        const name = f.filename,
          path = join(this.folder, name)
        const bytes = size(path)
        this.status.files[name] = {
          size: bytes,
          valid: bytes === f.bytes && !!this.status.files[name]?.valid,
          partial: size(path + '.part'),
        }
      }
  }
  // Switches must keep working while a large pack is being checked or downloaded.
  preference(key: AiSwitch, value: boolean) {
    if (!aiSwitches.includes(key) || typeof value !== 'boolean') throw Error('Invalid AI setting')
    this.status[key] = value
    if (!this.status.enabled || (!this.status.chatEnabled && !this.status.reviewEnabled))
      this.reset()
    try {
      this.save(this.status.active || this.restoring)
    } catch {
      this.status.error = 'fileError'
    }
    this.refresh()
  }
  private save(active = this.status.active) {
    const { cpu, autoReview, enabled, chatEnabled, reviewEnabled, revisions } = this.status
    writeFileSync(
      this.settings + '.new',
      JSON.stringify({ active, cpu, autoReview, enabled, chatEnabled, reviewEnabled, revisions }),
    )
    renameSync(this.settings + '.new', this.settings)
  }
  snapshot() {
    this.inspect()
    const status = this.status
    // Keep the pre-load memory budget while this process occupies part of it.
    const free = available(this.folder)
    status.resources.disk = free.disk
    if (!status.device) {
      status.resources.ram = free.ram
      if (status.runtime && !status.cpu && Date.now() - this.probed > 30000) {
        this.probed = Date.now()
        probeGpu(this.executable, (gpu) => {
          if (!this.status.device) {
            this.status.resources.gpu = gpu
            this.refresh()
          }
        })
      }
    }
    status.recommended = recommend(models, status)
    return this.status
  }
  refresh() {
    this.send(this.snapshot())
  }
  private update(model: Model, phase: 'checking' | 'downloading', bytes: number, total: number) {
    const prior = this.status.progress
    this.status.progress = { id: model.id, phase, bytes, total }
    if (prior?.phase !== phase || Date.now() - this.last > 200) {
      this.last = Date.now()
      this.send(this.status)
    }
  }
  private async verify(m: Model, f: ModelFile, path: string, signal: AbortSignal) {
    if (size(path) !== f.bytes) return false
    const hash = createHash('sha256')
    let read = 0
    this.update(m, 'checking', 0, f.bytes)
    for await (const chunk of createReadStream(path, { signal, highWaterMark: 2 ** 20 })) {
      hash.update(chunk)
      this.update(m, 'checking', (read += chunk.length), f.bytes)
    }
    return hash.digest('hex') === f.sha256
  }
  private async download(m: Model, f: ModelFile, path: string, signal: AbortSignal) {
    const part = path + '.part'
    let count = size(part)
    const space = await statfs(this.folder)
    if (space.bavail * space.bsize < f.bytes - count + 10485760) {
      this.status.error = 'noSpace'
      return false
    }
    if (count > f.bytes) count = 0
    this.update(m, 'downloading', count, f.bytes)
    if (count < f.bytes) {
      const response = await fetch(url(m, f), {
        headers: count ? { Range: 'bytes=' + count + '-' } : {},
        signal,
      })
      if (response.status === 200) count = 0
      else if (
        response.status !== 206 ||
        !response.headers.get('content-range')?.startsWith('bytes ' + count + '-')
      )
        throw Error('Download failed')
      if (!response.body) throw Error('Empty response')
      const file = await open(part, count ? 'a' : 'w')
      try {
        for await (const chunk of response.body) {
          signal.throwIfAborted()
          if (count + chunk.length > f.bytes) throw Error('Size mismatch')
          await file.writeFile(chunk)
          this.update(m, 'downloading', (count += chunk.length), f.bytes)
        }
      } finally {
        await file.close()
      }
    }
    if (count !== f.bytes) throw Error('Incomplete file')
    if (!(await this.verify(m, f, part, signal))) {
      await unlink(part)
      this.status.error = 'invalidFiles'
      return false
    }
    await rename(part, path)
    return true
  }
  cancel() {
    this.op?.abort()
  }
  async manage(action: Action, id?: string) {
    const state = this.status
    if (action === 'unload') {
      this.reset()
      return
    }
    if (action === 'cancel') {
      this.cancel()
      return
    }
    if (this.op) return
    const m = models.find((m) => m.id === id)
    const op = (this.op = new AbortController())
    state.error = undefined
    try {
      if (action === 'cpu' || action === 'auto' || action === 'disable') {
        this.reset()
        if (action === 'disable') state.active = ''
        else state.cpu = action === 'cpu'
      } else if (m && action === 'remove') {
        if (state.active === id || state.loaded === id) this.reset()
        if (state.active === id) {
          state.active = ''
          this.save()
        }
        delete state.revisions[m.id]
        for (const f of m.files) {
          const path = join(this.folder, f.filename)
          for (const name of [path, path + '.part']) if (existsSync(name)) await unlink(name)
        }
      } else if (m && ['use', 'verify', 'download'].includes(action)) {
        this.inspect()
        for (const f of m.files) {
          const path = join(this.folder, f.filename)
          const valid = await this.verify(m, f, path, op.signal)
          state.files[f.filename].valid = valid
          if (!valid) {
            if (state.active === id) {
              this.reset()
              state.active = ''
              this.save()
            }
            if (action !== 'download') {
              state.error = 'invalidFiles'
              return
            }
            if (!(await this.download(m, f, path, op.signal))) return
            state.files[f.filename].valid = true
          }
        }
        state.revisions[m.id] = m.revision
        if (
          (action === 'use' || (action === 'download' && !state.active)) &&
          state.runtime &&
          state.active !== id
        ) {
          this.reset()
          state.active = m.id
        }
      } else return
      this.save()
    } catch {
      if (!op.signal.aborted) state.error = action === 'download' ? 'downloadFailed' : 'fileError'
    } finally {
      this.op = undefined
      state.progress = undefined
      this.refresh()
    }
  }
}
