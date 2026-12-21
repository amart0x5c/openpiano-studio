import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { UpdateStatus, UpdateAction } from '../../shared/update'
import {
  plan,
  parseManifest,
  requireValid,
  versionNumber,
  UpdateError,
  type Plan,
} from './manifest'
import {
  installed,
  updatesDir,
  safePath,
  stage,
  checkSpace,
  matches,
  installPath,
  save,
} from './files'
import { startHelper } from './launch'

const repo = 'amart0x5c/openpiano-studio'
const latest = 'https://api.github.com/repos/' + repo + '/releases/latest'
const download = 'https://github.com/' + repo + '/releases/download/v'
interface Asset {
  name: string
  size: number
  digest: string
}
interface Release {
  tag_name: string
  draft: boolean
  prerelease: boolean
  assets: Asset[]
}
type Offer = { raw: string; hash: string; plan: Plan; zip: string; size: number; version: string }
type Settings = {
  automatic?: boolean
  dismissed?: string
  checked?: number
  etag?: string
  release?: Release
}

async function request(url: string, signal: AbortSignal, headers: Record<string, string> = {}) {
  for (let n = 0; n < 4; n++) {
    const response = await fetch(url, {
      signal,
      headers: { ...headers, 'User-Agent': 'OpenPianoStudio', 'Accept-Encoding': 'identity' },
      redirect: 'manual',
    })
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel()
      const dest = new URL(response.headers.get('location') ?? '', url)
      requireValid(dest.origin === 'https://release-assets.githubusercontent.com')
      url = dest.href
      continue
    }
    if (!response.ok && response.status !== 304) throw new UpdateError('network')
    return response
  }
  throw new UpdateError('network')
}

async function text(response: Response) {
  requireValid(response.body)
  const chunks: Uint8Array[] = []
  let length = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    requireValid((length += chunk.length) <= 4 * 1024 * 1024)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString()
}

export class Updater {
  private settings: Settings = {}
  private file: string
  private offer?: Offer
  private cancel?: AbortController
  state: UpdateStatus
  constructor(
    private base: string,
    private current: string,
    private workspace: () => string,
    private send: (state: UpdateStatus) => void,
    private quit: () => void,
    private enabled = true,
  ) {
    this.file = join(base, 'Runtime', 'updates.json')
    try {
      this.settings = JSON.parse(readFileSync(this.file, 'utf8')) ?? {}
    } catch {
      /* First run */
    }
    this.state = {
      phase: 'idle',
      automatic: this.settings.automatic !== false,
      checked: this.settings.checked,
      dismissed: this.settings.dismissed,
    }
    if (enabled && existsSync(join(base, 'Updates', 'failed'))) {
      this.state.phase = 'error'
      this.state.problem = 'rollback'
      try {
        rmSync(safePath(updatesDir(base, workspace()), 'failed'), { force: true })
      } catch {
        /* A read-only marker should not block startup. */
      }
    }
  }

  private change(patch: Partial<UpdateStatus>) {
    this.state = { ...this.state, ...patch }
    this.send(this.state)
  }

  private remember(patch: Settings) {
    const next = { ...this.settings, ...patch }
    save(this.file, next)
    this.settings = next
    this.change({
      automatic: next.automatic !== false,
      dismissed: next.dismissed,
      checked: next.checked,
    })
  }

  async action(action: UpdateAction) {
    try {
      if (action === 'status') return this.state
      if (action === 'dismiss' && this.state.version)
        this.remember({ dismissed: this.state.version })
      if (action === 'disable' || action === 'enable')
        this.remember({ automatic: action === 'enable' })
      if (action === 'cancel') this.cancel?.abort()
      if (['checking', 'downloading', 'installing'].includes(this.state.phase)) return this.state
      if (action === 'check') await this.check()
      if (action === 'download' && this.offer && ['available', 'error'].includes(this.state.phase))
        await this.download(this.offer)
      if (action === 'install' && this.offer && this.state.phase === 'ready') {
        this.change({ phase: 'installing' })
        await startHelper(
          this.base,
          this.workspace(),
          this.current,
          this.offer.version,
          this.offer.hash,
          this.offer.plan.runtime,
        )
        this.quit()
      }
    } catch (e) {
      const code = (e as NodeJS.ErrnoException)?.code ?? ''
      const problem =
        e instanceof UpdateError
          ? e.problem
          : code === 'ENOSPC'
            ? 'space'
            : code.startsWith('Z_') || e instanceof SyntaxError
              ? 'invalid'
              : e instanceof TypeError || e instanceof DOMException
                ? 'network'
                : 'files'
      this.change({ phase: 'error', problem })
    }
    return this.state
  }

  private async check() {
    this.offer = undefined
    this.change({
      phase: 'checking',
      version: undefined,
      notes: undefined,
      problem: undefined,
      bytes: undefined,
      received: 0,
    })
    if (!this.enabled) throw new UpdateError('unavailable')
    const signal = AbortSignal.timeout(20000)
    const response = await request(
      latest,
      signal,
      this.settings.etag ? { 'If-None-Match': this.settings.etag } : {},
    )
    const r: Release =
      response.status === 304 ? this.settings.release : JSON.parse(await text(response))
    requireValid(
      r &&
        !r.draft &&
        !r.prerelease &&
        typeof r.tag_name === 'string' &&
        r.tag_name.startsWith('v'),
    )
    const version = r.tag_name.slice(1)
    const cached = {
      checked: Date.now(),
      etag: response.headers.get('etag') ?? undefined,
      release: r,
    }
    if (versionNumber(version) <= versionNumber(this.current)) {
      this.remember(cached)
      this.change({ phase: 'current' })
      return
    }
    const zip = 'OpenPianoStudio-' + version + '-win-x64.zip'
    const index = 'OpenPianoStudio-update.json'
    const asset = r.assets.find((a) => a.name === index)
    const archive = r.assets.find((a) => a.name === zip)
    if (!asset || !archive) throw new UpdateError('unavailable')
    const root = download + version + '/'
    const raw = await text(await request(root + index, signal))
    const hash = createHash('sha256').update(raw).digest('hex')
    requireValid(asset.digest === 'sha256:' + hash && asset.size === Buffer.byteLength(raw))
    const m = parseManifest(raw, version)
    requireValid(archive.size === m.archiveBytes)
    const update = plan(m, installed(this.base, this.current))
    requireValid(update.bytes > 0)
    this.offer = { version, raw, hash, plan: update, size: m.archiveBytes, zip: root + zip }
    this.remember(cached)
    this.change({ phase: 'available', version, notes: m.notes, bytes: update.bytes })
  }

  private async download(offer: Offer) {
    const controller = new AbortController()
    this.cancel = controller
    const signal = controller.signal
    this.change({ phase: 'downloading', received: 0, problem: undefined })
    try {
      const dir = updatesDir(this.base, this.workspace())
      checkSpace(this.base, offer.plan.free)
      const changed = new Set(offer.plan.changed.map((f) => f.path))
      const wanted = parseManifest(offer.raw, offer.version)
      for (const f of wanted.files) {
        signal.throwIfAborted()
        const path = installPath(this.base, f.path, this.workspace())
        if (!changed.has(f.path) && !(await matches(path, f))) throw new UpdateError('files')
      }
      mkdirSync(dir, { recursive: true })
      writeFileSync(safePath(dir, 'index.json'), offer.raw)
      let last = 0
      await stage(
        safePath(dir, 'files'),
        offer.plan,
        offer.size,
        (start, end) =>
          request(offer.zip, AbortSignal.any([signal, AbortSignal.timeout(600000)]), {
            Range: 'bytes=' + start + '-' + (end - 1),
          }),
        signal,
        (received) => {
          if (Date.now() - last > 120) {
            last = Date.now()
            this.change({ received })
          }
        },
      )
      this.change({ phase: 'ready', received: offer.plan.bytes })
    } catch (e) {
      if (!signal.aborted) throw e
      this.change({ phase: 'available', received: 0 })
    } finally {
      this.cancel = undefined
    }
  }
}
