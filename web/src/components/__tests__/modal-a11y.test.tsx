// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Modal } from '../ui/Modal'
import { ModalWrapper } from '../../pages/network/ModalShared'

describe('dialog accessibility', () => {
  it('names the shared Modal and makes it programmatically focusable', () => {
    const html = renderToStaticMarkup(
      <Modal open onClose={() => {}} ariaLabel="Edit template"><button>ok</button></Modal>,
    )
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-label="Edit template"')
    expect(html).toContain('tabindex="-1"')
  })

  it('names the network ModalWrapper after its title', () => {
    const html = renderToStaticMarkup(<ModalWrapper title="Add rule" onClose={() => {}}>x</ModalWrapper>)
    expect(html).toContain('role="dialog"')
    expect(html).toContain('aria-label="Add rule"')
  })
})
