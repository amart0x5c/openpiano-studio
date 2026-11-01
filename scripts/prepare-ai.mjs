// Prepare the reviewed Windows x64 server for development and packaging.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'

const tag = 'b13525'
const zip = 'llama-' + tag + '-bin-win-vulkan-x64.zip'
const cache = '.studio/ai-review'
const destination = '.studio/Components/Assistant'
mkdirSync(cache, { recursive: true })
mkdirSync(destination, { recursive: true })
async function asset(url, file, hash) {
  const path = join(cache, file)
  let bytes
  if (existsSync(path)) bytes = readFileSync(path)
  else {
    const r = await fetch(url)
    if (!r.ok) throw Error(file + ' ' + r.status)
    bytes = Buffer.from(await r.arrayBuffer())
  }
  if (createHash('sha256').update(bytes).digest('hex') !== hash)
    throw Error('Unexpected build: ' + file)
  if (!existsSync(path)) writeFileSync(path, bytes)
  return bytes
}
const files = unzipSync(
  await asset(
    'https://github.com/ggml-org/llama.cpp/releases/download/' + tag + '/' + zip,
    zip,
    '9329b384c20ee3f1ca38d7e7fef63ea0da37105cc6bbf2539d62e9001e9b4750',
  ),
)
const selected =
  /^(?:llama-server\.exe|LICENSE-LLVM-OpenMP|(?:ggml(?:-base|-vulkan|-cpu-[a-z0-9-]+)?|llama(?:-common|-server-impl)?|mtmd|libomp)\.dll)$/
for (const name of [
  'LICENSE-LLVM-OpenMP',
  'llama-server.exe',
  'mtmd.dll',
  'llama-server-impl.dll',
  'ggml-vulkan.dll',
  'ggml-cpu-x64.dll',
])
  if (!files[name]) throw Error('Missing ' + name)
const output = {}
for (const [name, bytes] of Object.entries(files)) if (selected.test(name)) output[name] = bytes
for (const [name, hash] of Object.entries({
  LICENSE: '94f29bbed6a22c35b992c5c6ebf0e7c92f13b836b90f36f461c9cf2f0f1d010d',
  'LICENSE-jsonhpp': 'c0d068392ea65358b798b8c165103560f06e9e3b38c4ab4e2d8810a7b931af86',
  'LICENSE-shaderc': '41441f1c0fbb0da00f21c706a4a7ef1bc1e83327161520d59f7ae75eaef3b256',
})) {
  output[name] = await asset(
    'https://raw.githubusercontent.com/ggml-org/llama.cpp/' +
      tag +
      '/' +
      (name === 'LICENSE' ? '' : 'licenses/') +
      name,
    name,
    hash,
  )
}
for (const [name, bytes] of Object.entries(output)) {
  const path = join(destination, name)
  if (!existsSync(path) || !readFileSync(path).equals(bytes)) writeFileSync(path, bytes)
}
export const assistantFiles = Object.keys(output)
console.log('Verified llama.cpp', tag, assistantFiles.length, 'files')
