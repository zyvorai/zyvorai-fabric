// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { ReactNode } from 'react'

/** An inline message. `error` is announced to screen readers at once; `info` is not. */
export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error'; children: ReactNode }) {
  return (
    <div className="sn-note" role={tone === 'error' ? 'alert' : undefined} data-tone={tone}>
      {children}
    </div>
  )
}
