// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import assert from 'node:assert/strict'
import { launch, newConsolePage, openPage, serveDist, SIZES } from './page-harness.mjs'

const browser = await launch()
const server = serveDist(3129)
try {
  for (const [size, viewport] of Object.entries(SIZES)) {
    const deployed = []
    let sessions = 0
    const page = await newConsolePage(browser, size === 'phone' ? 'dark' : 'light', viewport, (path, req) => {
      if (path === '/sessions' && req.method() === 'POST') sessions++
      if (path !== '/agents') return
      if (req.method() === 'GET') return { items: deployed }
      const body = JSON.parse(req.postData())
      const record = { ...body, version: 'abcdef', created_at: new Date().toISOString(), digest_sha256: 'a'.repeat(64) }
      deployed.push(record)
      return record
    })
    await openPage(page, 'marketplace', 3129, 800)
    await page.waitForSelector('.market-card', { timeout: 5000 })
    assert.equal(await page.$$eval('.market-card', cards => cards.length), 6)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.select('.market select', 'Data')
    await page.type('.market input[type=search]', 'JSON')
    await page.waitForFunction(() => document.querySelectorAll('.market-card').length === 1)
    await page.click('.market-card button')
    await page.click('.market-config .zf-btn-primary')
    assert.equal(deployed.length, 0)
    await page.click('.market-config .zf-btn-primary')
    await page.waitForSelector('.market-success a', { timeout: 5000 })
    assert.equal(deployed.length, 1)
    assert.equal(deployed[0].name, 'market-json-shape')
    assert.deepEqual(deployed[0].manifest.credentials, [])
    await page.click('.market-success a')
    await page.waitForSelector('.studio-editor textarea', { timeout: 5000 })
    assert.equal(await page.$eval('.studio-editor select', el => el.value), deployed[0].name)
    assert.match(await page.$eval('.studio-editor textarea', el => el.value), /"tag"/)
    assert.equal(sessions, 0)
    await page.close()
    console.log(size, 'marketplace passed')
  }
} finally {
  await browser.close()
  server.close()
}
