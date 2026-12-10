// Keep isolated test profiles offline even if the recommended pack changes during GPU discovery.
export async function startOffline(page, enableAI = false) {
  const master = page.locator('#welcome-enabled')
  await master.check()
  await master.uncheck()
  await page.locator('.welcome .primary:not(.start-model)').click()
  await page.locator('.welcome').waitFor({ state: 'hidden' })
  if (enableAI) await page.evaluate(() => window.studio.aiPreference('enabled', true))
}
