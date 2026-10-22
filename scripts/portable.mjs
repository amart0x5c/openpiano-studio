import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('This preview targets Windows x64.')
const root = 'release/OpenPianoStudio'
const engine = '.studio/Components/Recognize'
if (!existsSync(join(engine, 'Recognize.exe'))) throw Error('Run engine/build.ps1 before packaging.')
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const files = []
const previous = join(root, 'components.json')
const existing = existsSync(previous) ? JSON.parse(readFileSync(previous, 'utf8')).files : []
const known = new Map(existing.map((f) => [f.path, f]))
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')

// Never copy an existing profile, workspace, local fixtures or development tree.
function add(component, path, source) {
  const destination = join(root, path)
  const data = typeof source === 'string' ? readFileSync(source) : source
  const sha256 = hash(data)
  if (
    known.get(path)?.sha256 !== sha256 ||
    !existsSync(destination) ||
    hash(readFileSync(destination)) !== sha256
  ) {
    mkdirSync(dirname(destination), { recursive: true })
    if (typeof source === 'string') copyFileSync(source, destination)
    else writeFileSync(destination, data)
  }
  files.push({ component, path, bytes: data.length, sha256 })
}
function include(component, base, prefix = '', sub = '') {
  for (const item of readdirSync(join(base, sub), { withFileTypes: true })) {
    const name = sub + item.name
    if (item.isDirectory()) include(component, base, prefix, name + '/')
    else if (item.isFile()) {
      if (component === 'electron' && name === 'resources/default_app.asar') continue
      const target =
        component === 'electron' && name === 'electron.exe' ? 'OpenPianoStudio.exe' : prefix + name
      add(component, target, join(base, name))
    } else throw Error('Unexpected link in package')
  }
}
include('electron', 'node_modules/electron/dist')
include('app', 'out', 'resources/app/out/')
add(
  'app',
  'resources/app/package.json',
  Buffer.from(
    JSON.stringify({
      name: pkg.name,
      productName: pkg.productName,
      version: pkg.version,
      type: 'module',
      main: pkg.main,
    }),
  ),
)
include('recognition', engine, 'Components/Recognize/')
const manifest = { version: pkg.version, platform: 'win32-x64', files }
writeFileSync(previous, JSON.stringify(manifest, null, 2))
console.log(
  'Local preview',
  root,
  files.length + ' files',
  Math.round(files.reduce((sum, f) => sum + f.bytes, 0) / 1048576) + ' MiB',
)
