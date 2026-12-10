import { startOffline } from './start.mjs'
// Exercise real Windows safeStorage across process restarts, using a disposable profile.
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { join, resolve } from 'node:path'
import { readFile, readdir, rm, writeFile } from 'node:fs/promises'

const packaged = process.argv.includes('--portable')
const base = resolve(packaged ? 'release/OpenPianoStudio' : '.studio')
const id = randomUUID()
const root = join(base, 'Temp', 'Smoke-' + id)
const files = join(root, 'Runtime', 'ProviderKeys')
const token = 'test-only-' + randomUUID()
const replacement = 'test-only-' + randomUUID()
const destination = { provider: 'openai', model: 'test-piano', address: '' }
let app, page

async function open(first = false) {
  app = await electron.launch({
    executablePath: packaged
      ? join(base, 'OpenPianoStudio.exe')
      : resolve('node_modules/electron/dist/electron.exe'),
    args: [...(packaged ? [] : ['.']), '--studio-smoke', '--studio-smoke-id=' + id],
  })
  await app.evaluate(() => {
    globalThis.fetch = async (url, opts) => {
      if (url !== 'https://api.openai.com/v1/models') throw Error('Unexpected request')
      globalThis.testHeader = opts.headers.authorization
      return Response.json({ data: [{ id: 'test-piano' }] })
    }
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  assert.equal((await page.evaluate(() => window.studio.info())).root, root)
  if (first) {
    await page.selectOption('.welcome > .setting select', 'uk')
    await startOffline(page)
  }
  await page.click('[data-nav=settings]')
  await page.click('[data-section=assistant]')
  if (first) {
    await page.click('#ai-enabled')
    await page.selectOption('#provider', 'openai')
  }
  await page.waitForSelector('#provider-key:enabled')
  assert.equal(await page.inputValue('#provider'), 'openai')
}

async function close() {
  await app.close()
  app = undefined
}
const status = (route = destination) =>
  page.evaluate((r) => window.studio.provider('status', r), route)
async function save() {
  await page.click('.save-provider')
  await page.waitForSelector('.save-provider:disabled')
  await page.waitForSelector('#provider-key:enabled')
  assert.equal(await page.locator('.providers [role=alert]').count(), 0)
  assert.equal(await page.inputValue('#provider-key'), '')
}
async function checkHeader(expected) {
  await page.click('.probe')
  await page.waitForSelector('#model-list:enabled')
  assert.ok(
    await app.evaluate((_, expected) => globalThis.testHeader === 'Bearer ' + expected, expected),
  )
}
async function checkProfile() {
  for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile()) continue
    const bytes = await readFile(join(file.parentPath, file.name))
    for (const key of [token, replacement]) {
      assert.ok(
        !bytes.includes(key) && !bytes.includes(Buffer.from(key, 'utf16le')),
        'Found raw credential in ' + file.name,
      )
    }
  }
}
try {
  await open(true)
  assert.ok(await page.isChecked('#remember-key'))
  await page.fill('#provider-key', token)
  await checkHeader(token)
  assert.deepEqual(await status(), { hasKey: false })
  await save()
  assert.deepEqual(await status(), { hasKey: true, remembered: true })
  assert.deepEqual(await status({ ...destination, provider: 'gemini' }), { hasKey: false })
  assert.equal((await readdir(files)).length, 1)
  if (process.argv.includes('--capture'))
    await page.screenshot({ path: '.studio/provider-key.png' })
  await close()
  await checkProfile()

  await open()
  await checkHeader(token)
  await page.fill('#provider-key', replacement)
  await save()
  await page.click('.advanced-ai summary')
  await page.check('#separate-review')
  await page.waitForSelector('.review-provider .forget-key')
  await page.click('.review-provider .probe')
  await page.waitForSelector('#review-model-list')
  assert.equal(await app.evaluate(() => globalThis.testHeader), 'Bearer ' + replacement)
  await page.uncheck('#separate-review')
  await close()
  await checkProfile()
  console.log('Key persistence, replacement and sharing across app restarts on Windows passed')

  await open()
  await checkHeader(replacement)
  await page.uncheck('#remember-key')
  await save()
  assert.deepEqual(await status(), { hasKey: true, remembered: false })
  assert.deepEqual(await readdir(files), [])
  await checkHeader(replacement)
  await close()
  await checkProfile()

  await open()
  assert.equal(await page.isChecked('#remember-key'), false)
  assert.deepEqual(await status(), { hasKey: false })
  await page.fill('#provider-key', token)
  await page.check('#remember-key')
  await save()
  await close()
  const [file] = await readdir(files)
  await writeFile(join(files, file), 'unreadable test data')
  await open()
  assert.equal((await status()).problem, 'keyUnreadable')
  await page.waitForSelector('.providers [role=alert]')
  await page.fill('#provider-key', replacement)
  await save()
  await checkHeader(replacement)
  await page.click('.forget-key')
  await page.waitForSelector('.forget-key', { state: 'detached' })
  assert.deepEqual(await status(), { hasKey: false })
  assert.deepEqual(await readdir(files), [])
  await close()
  await checkProfile()
  console.log('Session opt-out, recovery, deletion and plaintext profile scan passed')
} finally {
  if (app) await app.close()
  await rm(root, { recursive: true, force: true, maxRetries: 5 })
}
