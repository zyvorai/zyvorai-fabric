// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/**
 * Full-screen account shell in the apple.com sign-in style: a quiet canvas, the brand at the top
 * left, one centred column, and small print at the bottom. Light and dark come from the tokens.
 */
import type { ReactNode } from 'react'
import ThemeToggle from '../ThemeToggle'
import '../../styles/auth.css'

export type AuthShellProps = {
  logo?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  /** Small print under the form (instance details, how to find the password). */
  aside?: ReactNode
  footer?: ReactNode
  children?: ReactNode
}

export function AuthShell({ logo, title, subtitle, aside, footer, children }: AuthShellProps) {
  return (
    <div className="auth-page">
      <header className="auth-top">
        <div className="auth-brand">{logo}</div>
        <ThemeToggle />
      </header>
      <main className="auth-main" id="main">
        <div className="auth-column">
          <h1 className="auth-title">{title}</h1>
          {subtitle ? <p className="auth-subtitle">{subtitle}</p> : null}
          <div className="auth-body">{children}</div>
          {aside ? <div className="auth-aside">{aside}</div> : null}
        </div>
      </main>
      <footer className="auth-foot">{footer}</footer>
    </div>
  )
}
