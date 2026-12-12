// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, newConsolePage, openPage, serveDist, SIZES } from './page-harness.mjs'

const browser = await launch()
const server = serveDist(3135)
const dir = mkdtempSync(join(tmpdir(), 'knowledge-test-'))
try {
  const file = join(dir, 'notes.md')
  writeFileSync(file, 'Allocation private-marker')
  for (const [name, size] of Object.entries(SIZES)) {
    const writes = []
    const pins = []
    let enabled = false
    const page = await newConsolePage(browser, name === 'phone' ? 'dark' : 'light', size, (path, req) => {
      if (path === '/agent/memory/42' && req.method() === 'PATCH') {
        pins.push(JSON.parse(req.postData()))
        return { id: '42', pinned: true }
      }
      if (path !== '/agent/memory') return
      if (req.method() === 'GET') return { enabled, items: [{ id: '42', text: 'existing', pinned: !!pins.length }], proposals: [{ id: 'a', text: 'suggestion', tainted: true }] }
      writes.push(JSON.parse(req.postData()))
      return { id: 'new' }
    })
    page.setDefaultTimeout(5000)
    const leaks = []
    page.on('request', req => {
      if ((req.url() + req.postData()).includes('private-marker')) leaks.push(req.method())
    })
    await openPage(page, 'knowledge', 3135, 600)
    await (await page.waitForSelector('.kb input[multiple]')).uploadFile(file)
    await page.waitForSelector('.kb article')
    await page.type('.kb input[type=search]', 'allocation')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.click('.kb article button')
    await page.waitForSelector('.kb section [role=alert]')
    const save = '.kb section .zf-btn-primary'
    assert.ok(await page.$eval(save, el => el.disabled))
    enabled = true
    await page.click('.kb > section .kb-line button')
    await page.click('.kb article button')
    await page.waitForSelector(save + ':enabled')
    await page.focus('.kb section textarea')
    await page.keyboard.down('Control')
    await page.keyboard.press('a')
    await page.keyboard.up('Control')
    await page.keyboard.type('Reviewed excerpt')
    await page.select('.kb > section select', '30')
    await page.click('.kb > section input[type=checkbox]')
    assert.equal(writes.length, 0)
    await page.click(save)
    await page.waitForFunction(() => document.body.innerText.includes('Saved to memory'))
    assert.deepEqual(writes, [{ text: 'Source: notes.md · passage 1\nReviewed excerpt', kind: 'note', pinned: true, expires_in_days: 30 }])
    assert.deepEqual(leaks, [])
    assert.equal(await page.$eval('.kb > section a', el => el.target), '_blank')
    await page.evaluate(() => document.querySelector('.kb > section button').click())
    page.on('dialog', dialog => dialog.accept())
    await openPage(page, 'memory', 3135, 500)
    await page.waitForFunction(() => document.body.innerText.includes('Untrusted source') && document.body.innerText.includes('suggestion'))
    await page.click('input[aria-label="Search remembered notes"] + .sn-mem li button')
    await page.waitForFunction(() => document.body.innerText.includes('Unpin'))
    assert.deepEqual(pins, [{ pinned: true }])
    await page.type('input[aria-label="Search remembered notes"]', 'unknown')
    await page.waitForFunction(() => document.body.innerText.includes('No matching notes'))
    await page.close()
    console.log(name, 'knowledge passed')
  }
} finally {
  rmSync(dir, { recursive: true, force: true })
  await browser.close()
  server.close()
}
