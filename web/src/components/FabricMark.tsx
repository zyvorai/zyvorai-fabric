// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/**
 * The Fabric app icon: a rounded tile holding the Zyvor "Z" drawn as a thread that is knotted at
 * three nodes. The tile and the knots follow the theme; the thread keeps the Zyvor orange.
 */
export default function FabricMark({ className = 'w-8 h-8', title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      <rect width="32" height="32" rx="8" fill="var(--zf-ink)" />
      <path
        d="M9 9.5h14L9 22.5h14"
        fill="none"
        stroke="#ff5a15"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9" cy="9.5" r="2" fill="var(--zf-canvas)" />
      <circle cx="23" cy="9.5" r="2" fill="var(--zf-canvas)" />
      <circle cx="9" cy="22.5" r="2" fill="var(--zf-canvas)" />
      <circle cx="23" cy="22.5" r="2" fill="var(--zf-canvas)" />
    </svg>
  )
}
