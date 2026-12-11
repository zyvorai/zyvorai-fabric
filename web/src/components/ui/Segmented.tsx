// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { ReactNode } from 'react'

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
}

/** One choice out of a few, as a row of toggle buttons. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: Array<SegmentedOption<T>>
  onChange: (v: T) => void
  /** Names the group for assistive technology. */
  label: string
}) {
  return (
    <div className="sn-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="sn-seg-btn" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
