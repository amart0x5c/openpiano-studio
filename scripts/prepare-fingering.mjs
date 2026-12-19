// Finger placement works offline with the two models packaged at build time.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = '.studio/Components/Fingering'
const revision = '2c1a7806f723f12de35c7f232e452c159e4b4783'
const models = JSON.parse(readFileSync('licenses/inventory.json', 'utf8')).fingering
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
mkdirSync(dir, { recursive: true })
for (const [file, expected] of Object.entries(models)) {
  const path = join(dir, file)
  if (existsSync(path) && hash(readFileSync(path)) === expected) continue
  const url = `https://raw.githubusercontent.com/lumikey/piano-fingering-model/${revision}/js/models/${file}`
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) })
  if (!res.ok) throw Error('Could not download ' + url)
  const bytes = Buffer.from(await res.arrayBuffer())
  if (hash(bytes) !== expected) throw Error('Unexpected fingering model: ' + file)
  writeFileSync(path, bytes)
}
