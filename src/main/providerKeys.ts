import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SafeStorage } from 'electron'

type Encryption = Pick<
  SafeStorage,
  'isAsyncEncryptionAvailable' | 'encryptStringAsync' | 'decryptStringAsync'
>

export class ProviderKeyFiles {
  constructor(
    private folder: string,
    private storage?: Encryption,
  ) {}

  private path(id: string) {
    return join(this.folder, createHash('sha256').update(id).digest('hex') + '.bin')
  }

  private async encryption() {
    if (!this.storage || !(await this.storage.isAsyncEncryptionAvailable()))
      throw Error('Protected storage unavailable')
    return this.storage
  }

  async read(id: string): Promise<string> {
    let bytes: Buffer
    try {
      bytes = await readFile(this.path(id))
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return ''
      throw e
    }
    const storage = await this.encryption()
    const { result } = await storage.decryptStringAsync(bytes)
    const record = JSON.parse(result)
    // A copied or renamed file must never authorize a different server.
    if (record?.id !== id || typeof record.key !== 'string' || !record.key)
      throw Error('Invalid provider key record')
    return record.key
  }

  async save(id: string, key: string) {
    const storage = await this.encryption()
    const encrypted = await storage.encryptStringAsync(JSON.stringify({ id, key }))
    await mkdir(this.folder, { recursive: true })
    const path = this.path(id)
    const pending = path + '.' + randomUUID() + '.tmp'
    try {
      // Keep the previous key intact if encryption or writing fails.
      await writeFile(pending, encrypted, { flag: 'wx', mode: 0o600 })
      await rename(pending, path)
    } finally {
      await rm(pending, { force: true })
    }
  }

  remove(id: string) {
    return rm(this.path(id), { force: true })
  }
}
