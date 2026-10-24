import { createInterface } from 'node:readline'
import { spawn } from 'node:child_process'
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

  constructor(
    private root: string,
    dev: boolean,
  ) {
    const win = process.platform === 'win32'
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
      await writeFile(join(worker.cwd, 'page.png'), Buffer.from(dataUrl.slice(prefix.length), 'base64'))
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
