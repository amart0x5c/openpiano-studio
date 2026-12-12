import { _electron as electron } from 'playwright-core'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const packaged = process.argv.includes('--portable')
const base = packaged ? 'release/OpenPianoStudio' : '.studio'
const id = crypto.randomUUID()
const modelDir = resolve(base, 'Temp', 'Smoke-' + id, 'Models')
const filename = JSON.parse(readFileSync('licenses/assistant.json', 'utf8')).models[0].files[0]
  .filename
const legacy = resolve(modelDir, 'Assistant')
await mkdir(legacy, { recursive: true })
await writeFile(resolve(legacy, filename + '.part'), 'partial')
const app = await electron.launch({
  executablePath: resolve(
    packaged ? base + '/OpenPianoStudio.exe' : 'node_modules/electron/dist/electron.exe',
  ),
  args: [...(packaged ? [] : ['.']), '--studio-smoke', '--studio-smoke-id=' + id],
})
let profile
try {
  const w = await app.firstWindow()
  w.setDefaultTimeout(9000)
  const errors = []
  w.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  const find = (s) => w.locator(s),
    click = (s) => find(s).first().click()
  const shot = async (name) => {
    if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/' + name + '.png' })
  }
  const settings = () => click('[data-nav=settings]')
  const session = () => click('[data-nav=session]')
  const providers = () => click('[data-section=assistant]')
  profile = await w.evaluate(() => window.studio.info())
  await app.evaluate(() => {
    globalThis.requests = 0
    globalThis.fetch = async (url, opts) => {
      if (url === 'http://127.0.0.1:1234/api/v1/models')
        return Response.json({
          models: [
            {
              type: 'llm',
              key: 'test-vision',
              capabilities: { vision: true },
              loaded_instances: [{ id: 'vision' }],
            },
            {
              type: 'llm',
              key: 'test-text',
              capabilities: { vision: false },
              loaded_instances: [{ id: 'text' }],
            },
          ],
        })
      if (url !== 'http://127.0.0.1:1234/v1/chat/completions') throw Error('Unexpected address')
      globalThis.requests++
      return new Promise((_, reject) =>
        opts.signal.addEventListener('abort', () => {
          globalThis.aborted = true
          reject(Error('Cancelled'))
        }),
      )
    }
  })
  await find('.welcome > .setting select').selectOption('uk')
  await find('#welcome-enabled').check()
  await find('#provider').selectOption('lmstudio')
  await find('#model-list').selectOption('test-vision')
  await click('.advanced-ai summary')
  await click('#ai-review')
  await find('.auto-review').waitFor({ state: 'hidden' })
  await shot('ai-welcome-server')
  await click('.save-provider')
  await find('.hit').first().waitFor()
  const state = () => w.evaluate(() => window.studio.aiStatus())
  assert.equal((await state()).reviewEnabled, false)
  assert.equal((await state()).enabled, true)
  assert.equal(await w.evaluate(() => localStorage.separateReview), 'false')
  const xml = readFileSync('docs/research/reference.musicxml', 'utf8')
  const image =
    'data:image/png;base64,' + readFileSync('docs/research/piano.png').toString('base64')
  await w.evaluate((page) => window.studio.save({ title: 'Review toggle', pages: [page] }), {
    xml,
    image,
  })
  await click('[data-nav=library]')
  await click('.open-piece:has-text("Review toggle")')
  await click('.assistant-toggle')
  await find('.assistant textarea').waitFor()
  assert.equal(await find('.scope button[title]').count(), 0)
  const request = (mode) =>
    w.evaluate(
      (mode) =>
        window.studio.ask({
          mode,
          route: JSON.parse(localStorage['route.chat']),
          id: 'ai-test',
          locale: 'English',
          question: 'Test',
          context: 'Test',
        }),
      mode,
    )
  for (const mode of ['review', 'tempo']) assert.equal((await request(mode)).error, 'notReady')
  assert.equal(await app.evaluate(() => globalThis.requests), 0)
  await settings()
  await providers()
  await find('#model-list').waitFor()
  await click('#ai-chat')
  await find('#ai-chat:not(:checked)').waitFor()
  await click('#ai-review')
  await click('.auto-review input')
  await find('.auto-review input:not(:checked)').waitFor()
  await session()
  await click('.assistant-toggle')
  await find('.check-scan:enabled').waitFor()
  assert.equal(await find('.assistant textarea').count(), 0)
  assert.equal((await request('chat')).error, 'notReady')
  await click('.check-scan')
  await w.waitForFunction(() =>
    document.querySelector('.report .pack-head button:not(.check-scan)'),
  )
  await assertAfterRequest()
  async function assertAfterRequest() {
    for (let i = 0; i < 60; i++) {
      if (await app.evaluate(() => globalThis.requests > 0)) return
      await w.waitForTimeout(100)
    }
    throw Error('Shared route was not used for manual review')
  }
  await settings()
  await providers()
  await click('#ai-enabled')
  await find('#provider').waitFor({ state: 'detached' })
  assert.equal((await request('review')).error, 'notReady')
  assert.equal(await app.evaluate(() => globalThis.requests), 1)
  assert.ok(await app.evaluate(() => globalThis.aborted))
  await session()
  assert.equal(await find('.assistant-toggle').count(), 0)
  await w.reload()
  await find('.hit').first().waitFor()
  await settings()
  await providers()
  await find('#ai-enabled:not(:checked)').waitFor()
  await click('#ai-enabled')
  await find('#model-list').waitFor()
  assert.equal(await find('#ai-chat').isChecked(), false)
  assert.equal(await find('#ai-review').isChecked(), true)
  assert.equal(await find('.auto-review input').isChecked(), false)
  await click('#ai-chat')
  await find('#model-list').selectOption('test-text')
  await click('.save-provider')
  await find('.ai-features [role=alert]').waitFor()
  await find('#separate-review').check()
  await find('#review-model-list').selectOption('test-vision')
  await click('.review-provider .save-provider')
  await find('.auto-review input').waitFor()
  await w.evaluate(() => localStorage.removeItem('separateReview'))
  await w.reload()
  await settings()
  await providers()
  await find('#review-model-list').waitFor()
  assert.ok(await find('#separate-review').isChecked())
  assert.equal(await find('#model-list').inputValue(), 'test-text')
  assert.equal(await find('#review-model-list').inputValue(), 'test-vision')
  const settingsPage = find('main.settings')
  await settingsPage.evaluate((page) => {
    page.querySelector('.open-models').scrollIntoView({ block: 'center' })
  })
  const scroll = await settingsPage.evaluate((page) => page.scrollTop)
  assert.ok(scroll > 0)
  await click('.open-models')
  await find('main.models').waitFor()
  assert.equal(await find('dialog[open]').count(), 0)
  assert.equal(await settingsPage.isVisible(), false)
  await click('.back-models')
  await settingsPage.waitFor()
  assert.equal(await settingsPage.evaluate((page) => page.scrollTop), scroll)
  assert.ok(await find('.open-models').evaluate((button) => button === document.activeElement))
  assert.equal(await find('#review-model-list').inputValue(), 'test-vision')
  await click('[data-section=components]')
  await click('.open-models')
  await find('main.models .folder').waitFor()
  assert.equal(await find('.back-models').innerText(), 'До компонентів та файлів')
  assert.equal((await state()).folder, modelDir)
  assert.equal((await state()).files[filename].partial, 7)
  assert.equal(await find('.models .folder span').innerText(), modelDir)
  assert.equal(await find('.models .ai-pack').count(), 1)
  await click('.models details summary')
  assert.equal(await find('.models').evaluate((page) => page.scrollWidth > page.clientWidth), false)
  await w.keyboard.press('Escape')
  await find('.model-summary').waitFor()
  await click('[data-nav=library]')
  const search = find('.library-search input')
  await search.fill('Review')
  await app.evaluate(
    ({ BrowserWindow }, snapshot) =>
      BrowserWindow.getAllWindows()[0].webContents.send('ai:status', snapshot),
    { ...(await state()), progress: { phase: 'downloading', id: 'gemma', bytes: 5, total: 10 } },
  )
  await click('.model-activity')
  await find('main.models').waitFor()
  assert.equal(await search.isVisible(), false)
  assert.equal(await find('.back-models').innerText(), 'До попередньої сторінки')
  await click('.back-models')
  await search.waitFor()
  assert.equal(await search.inputValue(), 'Review')
  console.log('Model page return paths, scroll, provider selection and library search passed')
  // Exercise the download control without a network transfer or writing a pack.
  const simulated = {
    ...(await state()),
    runtime: true,
    active: '',
    recommended: '',
    resources: { ram: 0, disk: 0, gpu: null },
  }
  await app.evaluate(({ ipcMain }, snapshot) => {
    ipcMain.removeHandler('ai:manage')
    ipcMain.handle('ai:manage', (_, action, id) => {
      globalThis.selection = { action, id }
    })
    ipcMain.removeHandler('ai:status')
    ipcMain.handle('ai:status', () => snapshot)
  }, simulated)
  await w.evaluate(() => localStorage.clear())
  await w.reload()
  await find('#welcome-enabled:not(:checked)').waitFor()
  assert.equal(await find('.start-model').count(), 0)
  simulated.resources = { ram: 32 * 1024 ** 3, disk: 64 * 1024 ** 3, gpu: null }
  simulated.recommended = 'ministral'
  await app.evaluate(
    ({ BrowserWindow }, snapshot) =>
      BrowserWindow.getAllWindows()[0].webContents.send('ai:status', snapshot),
    simulated,
  )
  await find('.start-model:enabled').waitFor()
  assert.equal(await find('#first-model').inputValue(), 'ministral')
  assert.equal(await app.evaluate(() => globalThis.selection), undefined)
  await click('.start-model')
  await find('.welcome').waitFor({ state: 'hidden' })
  assert.deepEqual(await app.evaluate(() => globalThis.selection), {
    action: 'download',
    id: 'ministral',
  })
  assert.deepEqual(errors, [])
  console.log(
    'First launch, shared defaults, independent switches, cancellation, persistence, vision support and legacy routes passed',
  )
} catch (e) {
  const w = await app.firstWindow()
  console.error((await w.locator('body').innerText()).slice(-650))
  await w.screenshot({ path: '.studio/ai-settings-error.png' })
  throw e
} finally {
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + id)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 5 })
}
