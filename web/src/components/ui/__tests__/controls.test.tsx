// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Button, Notice, Pill, Segmented, toneOfStatus } from '..'

describe('Button', () => {
  it('is a plain button by default, never a form submit by accident', () => {
    const html = renderToStaticMarkup(<Button>Save</Button>)
    expect(html).toContain('type="button"')
    expect(html).toContain('zf-btn zf-btn-secondary')
  })
  it('takes a variant, a size and extra classes, and can submit when asked', () => {
    const html = renderToStaticMarkup(
      <Button variant="primary" size="sm" type="submit" className="extra" disabled>
        Go
      </Button>,
    )
    expect(html).toContain('zf-btn zf-btn-primary zf-btn-sm extra')
    expect(html).toContain('type="submit"')
    expect(html).toContain('disabled')
  })
})

describe('Pill', () => {
  it('shows its word in the chosen tone', () => {
    expect(renderToStaticMarkup(<Pill tone="bad">failed</Pill>)).toBe('<span class="sn-pill sn-pill-bad">failed</span>')
  })
  it('maps status words to tones', () => {
    expect(toneOfStatus('Completed')).toBe('ok')
    expect(toneOfStatus('denied')).toBe('bad')
    expect(toneOfStatus('running')).toBe('live')
    expect(toneOfStatus('pending')).toBe('idle')
    expect(toneOfStatus('cancelled')).toBe('idle')
    expect(toneOfStatus('whatever')).toBe('idle')
  })
})

describe('Notice', () => {
  it('announces errors and stays quiet for information', () => {
    expect(renderToStaticMarkup(<Notice tone="error">bad</Notice>)).toContain('role="alert"')
    expect(renderToStaticMarkup(<Notice>fyi</Notice>)).not.toContain('role=')
  })
})

describe('Segmented', () => {
  it('marks the chosen option as pressed and names the group', () => {
    const html = renderToStaticMarkup(
      <Segmented
        label="Show"
        value="b"
        onChange={() => {}}
        options={[
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ]}
      />,
    )
    expect(html).toContain('aria-label="Show"')
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(html.indexOf('aria-pressed="true"')).toBeGreaterThan(html.indexOf('>A<'))
  })
})
