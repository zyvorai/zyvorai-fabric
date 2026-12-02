// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react'

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

interface ModalProps {
  open: boolean
  onClose: () => void
  children: ReactNode
  /** Sizing/positioning classes for the card, e.g. 'max-w-md'. */
  className?: string
  /** Use the fully frosted Tier B treatment (single-instance chrome like
   *  CommandPalette/HelpDialog) instead of the default Tier A modal-card. */
  glass?: boolean
  /** Accessible name for the dialog (screen readers announce it on open). */
  ariaLabel?: string
}

/** Shared modal shell -- backdrop + card + Esc-to-close + click-outside. */
export function Modal({ open, onClose, children, className = 'max-w-md', glass = false, ariaLabel }: ModalProps) {
  const cardRef = useRef<HTMLDivElement>(null)

  // Move focus into the dialog on open and hand it back to the opener on close.
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const card = cardRef.current
    if (card && !card.contains(document.activeElement)) {
      const first = card.querySelector<HTMLElement>(FOCUSABLE)
      ;(first ?? card).focus()
    }
    return () => opener?.focus?.()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const card = cardRef.current
      if (!card) return
      const items = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (items.length === 0) {
        e.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const handleBackdropClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onClose()
  }

  return (
    <div className={glass ? 'glass-modal-backdrop' : 'modal-backdrop'} onClick={handleBackdropClick}>
      <div
        ref={cardRef}
        tabIndex={-1}
        className={`${glass ? 'glass-modal-card' : 'modal-card'} w-full ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
      >
        {children}
      </div>
    </div>
  )
}
