// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { InputHTMLAttributes, ReactNode } from 'react'
import { AlertCircle, ArrowRight, Loader2 } from 'lucide-react'

/** Text field whose label sits inside the box and floats up once there is a value or focus. */
export function FloatingInput({
  id,
  label,
  trailing,
  className = '',
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { id: string; label: string; trailing?: ReactNode }) {
  return (
    <div className="auth-field">
      <input id={id} placeholder=" " className={`auth-input ${className}`.trim()} {...rest} />
      <label htmlFor={id}>{label}</label>
      {trailing}
    </div>
  )
}

/** Round arrow button that sits inside the field's right edge and submits the form. */
export function AuthArrowSubmit({
  label,
  loading,
  disabled,
}: {
  label: string
  loading?: boolean
  disabled?: boolean
}) {
  return (
    <button type="submit" className="auth-arrow" aria-label={label} title={label} disabled={disabled || loading}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ArrowRight className="h-4 w-4" aria-hidden />}
    </button>
  )
}

export function AuthError({ message }: { message: string }) {
  return (
    <div className="auth-error" role="alert" aria-live="assertive">
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />
      <div>
        <strong>Unable to sign in</strong>
        <span>{message}</span>
      </div>
    </div>
  )
}

export function AuthCheckbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
}) {
  return (
    <label className="auth-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  )
}
