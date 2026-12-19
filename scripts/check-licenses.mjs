// Detect changes to the reviewed baseline. A match does not grant distribution rights.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
const sha = (data) => createHash('sha256').update(data).digest('hex')
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const review = json('licenses/inventory.json')

function requireReview(reason) {
  throw new Error(
    reason + '. Review licenses and redistribution terms before integration. See CONTRIBUTING.md.',
  )
}
// Pin the reviewed model repositories, filenames and paired vision projectors.
if (
  sha(JSON.stringify(json('licenses/assistant.json'))) !==
  '59b9bfe45b9244f238df147937bd5c783df26fb26a97cc1a7957d15c9db645ce'
)
  requireReview('Assistant catalog changed')
const pkg = json('package.json')
const { packages } = json('package-lock.json')
const direct = { ...pkg.dependencies, ...pkg.devDependencies }
if (!isDeepStrictEqual(Object.keys(direct).sort(), Object.keys(review.direct).sort()))
  requireReview('Dependency list changed')
for (const [name, version] of Object.entries(direct)) {
  const [expected, license] = review.direct[name]
  const installed = join('node_modules', name, 'package.json')
  if (existsSync(installed)) {
    const current = json(installed)
    if (current.version !== expected || current.license !== license)
      requireReview(name + ' installation')
  }
  const entry = packages['node_modules/' + name]
  if (version !== expected || entry?.version !== expected || entry?.license !== license)
    requireReview(name)
}
const tree = Object.entries(packages)
  .filter(([name]) => name)
  .map(([name, p]) => [name, p.version, p.license, p.integrity])
if (sha(JSON.stringify(tree)) !== review.npmLock) requireReview('Dependency tree changed')
for (const [file, hash] of Object.entries(review.microphone)) {
  if (sha(readFileSync(join('node_modules/@markusstrasser/pitchplease', file))) !== hash)
    requireReview('Microphone engine changed')
}
const requirements = readFileSync('engine/requirements.txt', 'utf8').trim().split(/\r?\n/)
for (const line of requirements) {
  const [name, version] = line.replace('[cpu]', '').split('==')
  if (!version || version !== review.engine[name]?.[0]) requireReview(line)
}

if (sha(JSON.stringify(json('src/renderer/src/hands/godot.json')) + '\n') !== review.godotHands)
  requireReview('Hand geometry changed')

if (process.argv.includes('--engine')) {
  for (const [file, hash] of Object.entries(review.fingering)) {
    if (sha(readFileSync(join('.studio/Components/Fingering', file))) !== hash)
      requireReview('Fingering model changed')
  }
  const dir = '.studio/Components/Recognize'
  const files = readdirSync(dir, { recursive: true }).filter((file) =>
    file.toLowerCase().endsWith('.onnx'),
  )
  const actual = Object.fromEntries(
    files.map((file) => [basename(file), sha(readFileSync(join(dir, file)))]),
  )
  if (
    files.length !== Object.keys(review.models).length ||
    !isDeepStrictEqual(actual, review.models)
  )
    requireReview('Model files changed')
}
console.log('License inventory matches the reviewed dependencies.')
