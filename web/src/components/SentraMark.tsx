// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useId } from 'react'

/**
 * The Sentra app icon: a gradient tile holding an "S" drawn as a single thread with a node at
 * each end, the agent watching and the action it takes. The gradient is the same in both themes.
 */
export default function SentraMark({ className = 'w-8 h-8', title }: { className?: string; title?: string }) {
  const id = useId()
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={id} x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff5a15" />
          <stop offset="0.55" stopColor="#ff2d78" />
          <stop offset="1" stopColor="#7a5cff" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <path
        d="M21.5 11c0-2.2-2.4-3.5-5.5-3.5S10.5 8.8 10.5 11c0 5.6 11 3 11 9.5 0 2.2-2.4 4-5.5 4s-5.5-1.5-5.5-3.7"
        fill="none"
        stroke="#fff"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="21.5" cy="11" r="2.1" fill="#fff" />
      <circle cx="10.5" cy="20.8" r="2.1" fill="#fff" />
    </svg>
  )
}
