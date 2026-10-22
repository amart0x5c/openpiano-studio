import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'

export class Recognizer {
  private process?: ChildProcess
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
  cancel() {
    this.cancelled = true
    this.process?.kill()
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
    let cwd: string | undefined
    try {
      cwd = await mkdtemp(join(this.root, 'Temp', 'page-'))
      await writeFile(join(cwd, 'page.png'), Buffer.from(dataUrl.slice(prefix.length), 'base64'))
      if (this.cancelled) throw new Error('Cancelled')
      await new Promise<void>((done, fail) => {
        const child = spawn(this.exe, this.args, {
          cwd,
          windowsHide: true,
          stdio: 'ignore',
          env: { ...process.env, PYTHONUTF8: '1', OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '2' },
        })
        this.process = child
        child.once('error', fail)
        child.once('close', (code) =>
          code === 0 && !this.cancelled ? done() : fail(new Error('Recognition failed')),
        )
      })
      return await readFile(join(cwd, 'page.musicxml'), 'utf8')
    } finally {
      this.process = undefined
      this.busy = false
      if (cwd) await rm(cwd, { recursive: true, force: true, maxRetries: 3 })
    }
  }
}
