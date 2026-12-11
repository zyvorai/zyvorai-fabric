// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router'
import { LogOut, Menu, Search, X } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { NAV_GROUPS, flattenNavGroup } from '../navigation/navConfig'
import ConnectionStatus from './ConnectionStatus'
import CommandPalette from './CommandPalette'
import Breadcrumb from './Breadcrumb'
import HelpDialog, { type HelpTab } from './HelpDialog'
import { useSequenceShortcuts } from '../hooks/useSequenceShortcut'
import SentraMark from './SentraMark'
import ThemeToggle from './ThemeToggle'
import TopNav from './nav/TopNav'
import RunTicker from './nav/RunTicker'
import { useAgentPulse } from '../hooks/useAgentPulse'
import { useKeyboardShortcut, isInputFocused } from '../hooks/useKeyboardShortcut'
import { useRecordRecentPage } from '../hooks/useRecordRecentPage'
import { useTableLabels } from '../hooks/useTableLabels'

function ConsoleShortcuts({
  helpOpen,
  helpTab,
  onOpenHelp,
  onCloseHelp,
  onHelpTabChange,
}: {
  helpOpen: boolean
  helpTab: HelpTab
  onOpenHelp: (tab?: HelpTab) => void
  onCloseHelp: () => void
  onHelpTabChange: (tab: HelpTab) => void
}) {
  const navigate = useNavigate()
  const shortcuts = useMemo(
    () => [
      { sequence: ['g', 'd'] as [string, string], handler: () => navigate('/app') },
      { sequence: ['g', 'v'] as [string, string], handler: () => navigate('/app/vms') },
      { sequence: ['g', 'n'] as [string, string], handler: () => navigate('/app/network') },
      { sequence: ['g', 's'] as [string, string], handler: () => navigate('/app/storage') },
      { sequence: ['g', 'c'] as [string, string], handler: () => navigate('/app/create') },
      { sequence: ['g', 'l'] as [string, string], handler: () => navigate('/app/logs') },
      { sequence: ['g', 'b'] as [string, string], handler: () => navigate('/app/backups') },
      { sequence: ['g', 'i'] as [string, string], handler: () => navigate('/app/disk-images') },
      { sequence: ['g', 'e'] as [string, string], handler: () => navigate('/app/live-metrics') },
    ],
    [navigate],
  )
  useSequenceShortcuts(shortcuts)

  useKeyboardShortcut({
    key: '?',
    handler: (e) => {
      if (isInputFocused()) return
      e.preventDefault()
      if (helpOpen) onCloseHelp()
      else onOpenHelp('shortcuts')
    },
  })

  return (
    <HelpDialog open={helpOpen} tab={helpTab} onClose={onCloseHelp} onTabChange={onHelpTabChange} />
  )
}

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [mobileNav, setMobileNav] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [helpTab, setHelpTab] = useState<HelpTab>('shortcuts')
  const pulse = useAgentPulse()
  useRecordRecentPage()
  const mainRef = useRef<HTMLElement>(null)
  useTableLabels(mainRef)
  useEffect(() => {
    if (!mobileNav) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileNav(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileNav])

  const onLogout = () => {
    logout()
    navigate('/')
  }

  return (
    <div className="console-shell">
      <a href="#main-content" className="zf-skip-link">
        Skip to content
      </a>
      <ConsoleShortcuts
        helpOpen={helpOpen}
        helpTab={helpTab}
        onOpenHelp={(tab = 'shortcuts') => {
          setHelpTab(tab)
          setHelpOpen(true)
        }}
        onCloseHelp={() => setHelpOpen(false)}
        onHelpTabChange={setHelpTab}
      />
      <CommandPalette onOpenHelp={(tab) => { setHelpTab(tab ?? 'shortcuts'); setHelpOpen(true) }} />

      <header className="console-topbar">
        <button
          type="button"
          className="lg:hidden zf-btn zf-btn-ghost zf-btn-sm !px-2"
          onClick={() => setMobileNav((v) => !v)}
          aria-label="Toggle navigation"
          aria-expanded={mobileNav}
        >
          {mobileNav ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>
        <Link to="/app" className="console-brand">
          <SentraMark className="w-6 h-6" />
          <span className="font-semibold tracking-[-0.02em]">Sentra</span>
        </Link>
        <div className="topnav-desktop">
          <TopNav pulse={pulse} />
        </div>
        <div className="flex-1" />
        <button
          type="button"
          className="zf-btn zf-btn-ghost zf-btn-sm console-topbar-search"
          onClick={() =>
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))
          }
        >
          <Search className="w-3.5 h-3.5" />
          Search
          <kbd className="text-[10px] text-[var(--zf-muted)] ml-1">⌘K</kbd>
        </button>
        <ConnectionStatus />
        <ThemeToggle />
        <Link to="/" className="text-xs text-[var(--zf-muted)] hidden md:inline hover:text-[var(--zf-ink)]">
          Site
        </Link>
        <span className="text-xs text-[var(--zf-muted)] hidden sm:inline">{user?.username}</span>
        <button type="button" className="zf-btn zf-btn-ghost zf-btn-sm !px-2" onClick={onLogout} title="Sign out">
          <LogOut className="w-3.5 h-3.5" />
        </button>
      </header>

      <RunTicker pulse={pulse} />

      {mobileNav ? (
        <>
          <div className="console-sheet-backdrop" onClick={() => setMobileNav(false)} aria-hidden />
          <aside className="console-sheet" aria-label="Navigation">
            {NAV_GROUPS.map((group) => (
              <div key={group.name} className="console-sidebar-group">
                <div className="console-sidebar-label">{group.compact}</div>
                {flattenNavGroup(group).map((item) => {
                  const Icon = item.icon
                  return (
                    <NavLink
                      key={`${group.name}-${item.path}`}
                      to={item.path}
                      end={item.path === '/app'}
                      className={({ isActive }) => `console-nav-link${isActive ? ' active' : ''}`}
                      onClick={() => setMobileNav(false)}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  )
                })}
              </div>
            ))}
          </aside>
        </>
      ) : null}

      <main id="main-content" ref={mainRef} className="console-main" role="main">
        <Breadcrumb />
        {children}
      </main>
    </div>
  )
}
