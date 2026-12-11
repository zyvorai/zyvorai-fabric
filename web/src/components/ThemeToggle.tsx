// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme } from '../contexts/ThemeContext'
import { THEME_LABELS, nextPreference } from '../lib/theme'

/** Compact top-bar control: each press moves System, Light, Dark, System. */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const { preference, cyclePreference } = useTheme()
  const Icon = preference === 'system' ? Monitor : preference === 'light' ? Sun : Moon
  const label = `Theme: ${THEME_LABELS[preference]}. Switch to ${THEME_LABELS[nextPreference(preference)]}`

  return (
    <button
      type="button"
      onClick={cyclePreference}
      className={`zf-btn zf-btn-ghost zf-btn-sm !px-2 ${className}`.trim()}
      title={label}
      aria-label={label}
    >
      <Icon className="w-3.5 h-3.5" />
    </button>
  )
}
