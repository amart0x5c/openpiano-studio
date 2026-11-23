import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import type { FingeringKey, PrintedDigit, ScorePage } from '../shared/studio'
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'

export class Recognizer {
  private worker?: ReturnType<Recognizer['launch']>
  private idle?: ReturnType<typeof setTimeout>
  private cleanup: Promise<void> = Promise.resolve()
  private busy = false
  private cancelled = false
  private exe: string
  private args: string[]
  readonly directory: string
  readonly fingeringPath: string

  constructor(
    private root: string,
    dev: boolean,
  ) {
    const win = process.platform === 'win32'
    this.fingeringPath = join(root, 'Components', 'Fingering')
    this.directory = join(root, 'Components', 'Recognize')
    this.exe = join(this.directory, win ? 'Recognize.exe' : 'Recognize')
    this.args = []
    if (dev && !existsSync(this.exe)) {
      const repo = dirname(root)
      this.directory = join(repo, '.venv')
      this.exe = join(this.directory, win ? 'Scripts/python.exe' : 'bin/python')
      this.args = ['-B', join(repo, 'engine', 'recognize.py')]
    }
  }
  get available() {
    return existsSync(this.exe)
  }
  private prediction?: ReturnType<typeof execFile>

  private scanner?: ReturnType<typeof execFile>

  // Share one local text recognizer across pages without starting homr again.
  // This runs outside the import worker, so OCR failure cannot lose a score.
  async readDigits(pages: ScorePage[]): Promise<PrintedDigit[][]> {
    const prefix = 'data:image/png;base64,'
    if (
      pages.length > 50 ||
      pages.some(
        ({ image }) =>
          image !== undefined &&
          (typeof image !== 'string' || !image.startsWith(prefix) || image.length > 60_000_000),
      )
    )
      throw Error('Invalid pages')
    this.scanner?.kill()
    return new Promise((resolve, reject) => {
      const child = execFile(
        this.exe,
        [...this.args, '--printed'],
        {
          cwd: join(this.root, 'Temp'),
          windowsHide: true,
          encoding: 'utf8',
          timeout: 30000 + pages.length * 10000,
          maxBuffer: 6_000_000,
          env: { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' },
        },
        (error, output) => {
          if (this.scanner === child) this.scanner = undefined
          if (!error) {
            try {
              const results = output
                .trim()
                .split(/\r?\n/)
                .map((line) => JSON.parse(line))
              if (results.length === pages.length) {
                resolve(results)
                return
              }
            } catch {
              /* A partial response is not a completed scan. */
            }
          }
          reject(Error('Could not read printed fingering'))
        },
      )
      this.scanner = child
      // Respect pipe backpressure instead of queueing the whole book in memory.
      function* images() {
        for (const { image } of pages) yield (image?.slice(prefix.length) ?? '') + '\n'
      }
      if (child.stdin) void pipeline(images(), child.stdin).catch(() => child.kill())
    })
  }

  stopFingering() {
    this.scanner?.kill()
    this.scanner = undefined
    this.prediction?.kill()
    this.prediction = undefined
  }

  async fingering(keys: FingeringKey[]): Promise<number[]> {
    if (
      !Array.isArray(keys) ||
      keys.length > 100000 ||
      !keys.every(
        (k) =>
          Array.isArray(k) &&
          k.length === 5 &&
          k.every(Number.isSafeInteger) &&
          k[0] >= 21 &&
          k[0] <= 108 &&
          (k[1] === 1 || k[1] === 2) &&
          k[2] >= 0 &&
          k[3] > 0 &&
          k[4] >= 0 &&
          k[4] <= 5,
      )
    )
      throw Error('Invalid fingering request')
    this.stopFingering()
    // Reuse the offline ONNX runtime without loading the page recognition pipeline.
    return new Promise((resolve, reject) => {
      const child = execFile(
        this.exe,
        [...this.args, '--fingering'],
        {
          cwd: this.fingeringPath,
          windowsHide: true,
          timeout: 90000,
          encoding: 'utf8',
          env: { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' },
        },
        (error, data) => {
          if (this.prediction === child) this.prediction = undefined
          if (!error) {
            try {
              const result = JSON.parse(data)
              if (
                Array.isArray(result) &&
                result.length === keys.length &&
                result.every((f) => Number.isInteger(f) && f >= 0 && f <= 5)
              ) {
                resolve(result)
                return
              }
            } catch {
              /* Unexpected worker output. */
            }
          }
          reject(Error('Fingering unavailable'))
        },
      )
      this.prediction = child
      child.stdin?.on('error', () => child.kill())
      child.stdin?.end(JSON.stringify(keys))
    })
  }

  private launch(cwd: string) {
    const child = spawn(this.exe, [...this.args, '--worker'], {
      cwd,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { ...process.env, PYTHONUTF8: '1', OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '2' },
    })
    const lines = createInterface({ input: child.stdout })
    let pending: ((ok: boolean) => void) | undefined
    function finish(ok: boolean) {
      const resolve = pending
      pending = undefined
      resolve?.(ok)
    }
    lines.on('line', (line) => {
      if (line === 'ready') finish(true)
    })
    child.stdin.on('error', () => finish(false))
    child.once('error', () => finish(false))
    const closed = new Promise<void>((resolve) =>
      child.once('close', () => {
        finish(false)
        if (this.worker?.child === child) this.worker = undefined
        resolve()
      }),
    )
      .then(() => rm(cwd, { recursive: true, force: true, maxRetries: 4 }))
      .catch(() => {})
    return {
      child,
      cwd,
      closed,
      request: () =>
        new Promise<boolean>((resolve) => {
          if (child.exitCode !== null || child.stdin.destroyed) {
            resolve(false)
            return
          }
          pending = resolve
          child.stdin.write('page\n')
        }),
    }
  }
  async cancel() {
    this.cancelled = true
    clearTimeout(this.idle)
    const current = this.worker
    this.worker = undefined
    if (current) {
      current.child.kill()
      this.cleanup = current.closed
    }
    await this.cleanup
  }

  async recognize(dataUrl: string): Promise<string> {
    const prefix = 'data:image/png;base64,'
    if (
      !this.available ||
      this.busy ||
      typeof dataUrl !== 'string' ||
      !dataUrl.startsWith(prefix) ||
      dataUrl.length > 60_000_000
    )
      throw new Error('Page unavailable')
    this.busy = true
    this.cancelled = false
    clearTimeout(this.idle)
    try {
      if (!this.worker) {
        const cwd = await mkdtemp(join(this.root, 'Temp', 'page-'))
        if (this.cancelled) {
          await rm(cwd, { recursive: true, force: true })
          throw Error('Cancelled')
        }
        this.worker = this.launch(cwd)
      }
      const worker = this.worker
      await writeFile(
        join(worker.cwd, 'page.png'),
        Buffer.from(dataUrl.slice(prefix.length), 'base64'),
      )
      if (this.cancelled || !(await worker.request()) || this.cancelled)
        throw Error('Recognition failed')
      const xml = await readFile(join(worker.cwd, 'page.musicxml'), 'utf8')
      // The dialog releases the worker on completion. Also handle renderer exits.
      this.idle = setTimeout(() => void this.cancel(), 30000)
      return xml
    } catch (error) {
      await this.cancel()
      throw error
    } finally {
      this.busy = false
    }
  }
}
