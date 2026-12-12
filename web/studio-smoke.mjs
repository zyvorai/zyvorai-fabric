// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
// Run after npm run build. Every API request is handled by the local fixture.
import assert from 'node:assert/strict'
import { launch, newConsolePage, openPage, serveDist, SIZES } from './page-harness.mjs'

const browser = await launch()
const server = serveDist(3128)
try {
  for (const [name, size] of Object.entries(SIZES)) {
    const calls = []
    const page = await newConsolePage(browser, name === 'phone' ? 'dark' : 'light', size, (path, req) => {
      if (path === '/sessions' && req.method() === 'POST') {
        calls.push(JSON.parse(req.postData()))
        return { id: 'fixture-' + calls.length, status: 'running' }
      }
      if (path.startsWith('/sessions/fixture-')) return { status: 'completed' }
    })
    page.on('dialog', dialog => dialog.accept())
    await openPage(page, 'studio', 3128, 900)
    await page.waitForSelector('.studio-node', { timeout: 5000 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.equal(await page.$$eval('.studio-canvas path[marker-end]', items => items.length), 2)
    for (const node of await page.$$('.studio-node')) {
      await node.click()
      await page.select('.studio-editor select', 'code-fixer')
    }
    await page.click('.studio-bar .zf-btn-primary')
    await page.waitForFunction(() => document.querySelector('.studio-main')?.textContent.includes('3/3 completed'),
      { timeout: 15000 })
    assert.equal(calls.length, 3)
    assert.equal(new Set(calls.map(c => c.request_id)).size, 3)
    assert.ok(calls[2].input.includes('checklist'))
    assert.equal(await page.$$eval('.studio-row a', links => links.length), 3)
    await page.close()
    console.log(name, 'Studio workflow passed')
  }
} finally {
  await browser.close()
  server.close()
}
