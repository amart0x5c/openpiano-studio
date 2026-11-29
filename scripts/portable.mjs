import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  copyFileSync,
  readdirSync,
} from 'node:fs'
import { join, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('This preview targets Windows x64.')
const root = process.argv.includes('--stage')
  ? '.studio/stage/OpenPianoStudio'
  : 'release/OpenPianoStudio'
const engine = '.studio/Components/Recognize'
if (!existsSync(join(engine, 'Recognize.exe')))
  throw Error('Run engine/build.ps1 before packaging.')
execFileSync(process.execPath, ['scripts/check-licenses.mjs', '--engine'], { stdio: 'inherit' })
const notices = JSON.parse(
  execFileSync('.venv/Scripts/python.exe', ['-B', 'engine/check_components.py'], {
    encoding: 'utf8',
    windowsHide: true,
  }),
)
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
      if (component === 'electron' && name === 'electron.exe') {
        const branded = '.studio/OpenPianoStudio.exe'
        execFileSync(
          '.venv/Scripts/python.exe',
          ['-B', 'scripts/windows_icon.py', join(base, name), branded, 'src/main/studio.ico'],
          { stdio: 'inherit', windowsHide: true },
        )
        add(component, 'OpenPianoStudio.exe', branded)
      } else add(component, prefix + name, join(base, name))
    } else throw Error('Unexpected link in package')
  }
}
include('electron', 'node_modules/electron/dist')
add('app', 'resources/app/studio.ico', 'src/main/studio.ico')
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
for (const file of Object.keys(
  JSON.parse(readFileSync('licenses/preview.json', 'utf8')).fingering,
)) {
  add('fingering', 'Components/Fingering/' + file, join('.studio/Components/Fingering', file))
}
const { assistantFiles } = await import('./prepare-ai.mjs')
for (const file of assistantFiles) {
  const name = 'Components/Assistant/' + file
  add('assistant', name, join('.studio', name))
}
for (const name of notices) {
  add('notices', 'Licenses/engine/' + name, join('.studio/notices', name))
}
for (const name of [
  'preview.json',
  'assistant.json',
  'LGPL-3.0.txt',
  'GPL-3.0.txt',
  'godot-hands.txt',
  'lumikey.txt',
  'pitchplease.txt',
]) {
  add('notices', 'Licenses/' + name, 'licenses/' + name)
}
for (const name of [...Object.keys(pkg.dependencies), 'scheduler']) {
  const folder = join('node_modules', name)
  for (const file of readdirSync(folder)) {
    if (/^(license|notice|copying)([.-].*)?$/i.test(file)) {
      add('notices', 'Licenses/' + name + '/' + file, join(folder, file))
    }
  }
}
const manifest = { version: pkg.version, platform: 'win32-x64', files }
writeFileSync(previous, JSON.stringify(manifest, null, 2))
console.log(
  'Local preview',
  root,
  files.length + ' files',
  Math.round(files.reduce((sum, f) => sum + f.bytes, 0) / 1048576) + ' MiB',
)
