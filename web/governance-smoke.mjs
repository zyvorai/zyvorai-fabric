// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import assert from 'node:assert/strict'
import { launch, newConsolePage, openPage, serveDist, SIZES } from './page-harness.mjs'
import { mockBody } from './mock-data.mjs'

const browser = await launch()
const server = serveDist(3130)
try {
  for (const [name, size] of Object.entries(SIZES)) {
    let stored = null
    const writes = []
    const page = await newConsolePage(browser, name === 'phone' ? 'dark' : 'light', size, (path, req) => {
      if (!path.includes('/changeset-policies/')) return
      if (req.method() === 'PUT') {
        const body = JSON.parse(req.postData())
        writes.push(body)
        stored = { ...mockBody(path), policy: { ...body, version: 3, expires_at: '2099-01-01' } }
      }
      if (req.method() === 'DELETE') { writes.push('remove'); stored = null }
      return stored
    })
    await openPage(page, 'governance', 3130, 900)
    const click = async text => {
      const handle = await page.waitForFunction(label =>
        [...document.querySelectorAll('.gov button')].find(button => button.textContent === label && !button.disabled),
      { timeout: 4000 }, text)
      await handle.asElement().click()
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await click('Review timed grant')
    assert.equal(writes.length, 0)
    await click('Confirm grant')
    await click('Review removal')
    assert.equal(writes[0].ttl_minutes, 15)
    assert.deepEqual(writes[0].kinds, ['added'])
    stored.policy.version++
    await click('Confirm removal')
    await page.waitForSelector('.gov [role=alert]', { timeout: 4000 })
    assert.equal(writes.length, 1)
    await click('Review removal')
    await click('Confirm removal')
    await click('Review timed grant')
    assert.equal(writes[1], 'remove')
    await page.close()
    console.log(name, 'governance passed')
  }
} finally {
  await browser.close()
  server.close()
}
