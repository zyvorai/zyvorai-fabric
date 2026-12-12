// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import assert from 'node:assert/strict'
import { launch, newConsolePage, openPage, serveDist, SIZES } from './page-harness.mjs'

const browser = await launch()
const server = serveDist(3134)
try {
  for (const [name, size] of Object.entries(SIZES)) {
    const page = await newConsolePage(browser, name === 'phone' ? 'dark' : 'light', size)
    await openPage(page, 'agent-insights', 3134, 800)
    await page.waitForSelector('.insight-chart button', { timeout: 5000 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const count = selector => page.$$eval(selector, els => els.length)
    assert.equal(await count('.insight-chart button'), 7)
    assert.equal(await count('.insight-incident'), 1)
    await page.select('select[aria-label="Window"]', '1')
    assert.equal(await count('.insight-chart button'), 24)
    const boxes = await page.$$('.insight-scroll input')
    await boxes[0].click()
    await boxes[1].click()
    await page.waitForSelector('.insights a[href*="runs/compare"]', { timeout: 3000 })
    const output = () => page.$eval('.insights output', el => el.textContent)
    assert.match(await output(), /incomplete pricing/)
    const model = await page.$eval('.insight-fields select', el => el.options[1].value)
    await page.select('.insight-fields select', model)
    assert.match(await output(), /Projected spend.*USD/)
    await page.select('select[aria-label="Agent"]', 'pdf-brief')
    assert.equal(await count('.insight-incident'), 0)
    assert.equal(await count('.insight-scroll input'), 1)
    assert.equal(await count('.insights a[href*="runs/compare"]'), 0)
    await page.close()
    console.log(name, 'insights passed')
  }
} finally {
  await browser.close()
  server.close()
}
