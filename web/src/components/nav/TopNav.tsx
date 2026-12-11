// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router'
import { ChevronDown } from 'lucide-react'
import { NAV_GROUPS, flattenNavGroup, type NavGroup } from '../../navigation/navConfig'
import type { AgentPulse } from '../../lib/agentOverview'

const INFRA_KEY = 'infrastructure'

function pathInGroup(pathname: string, group: NavGroup): boolean {
  return flattenNavGroup(group).some(
    (i) => i.path !== '/app' && (pathname === i.path || pathname.startsWith(i.path + '/')),
  ) || (group.name === 'Agents' && (pathname === '/app' || pathname.startsWith('/app/merion') || pathname.startsWith('/app/agents') || pathname.startsWith('/app/sessions')))
}

function GroupLinks({ group, onNavigate }: { group: NavGroup; onNavigate: () => void }) {
  return (
    <>
      {flattenNavGroup(group).map((item) => {
        const Icon = item.icon
        return (
          <NavLink
            key={item.path}
            to={item.path}
            viewTransition
            end={item.path === '/app'}
            className={({ isActive }) => `topnav-link${isActive ? ' active' : ''}`}
            onClick={onNavigate}
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden />
            <span className="truncate">{item.label}</span>
          </NavLink>
        )
      })}
    </>
  )
}

function PulseBadge({ pulse }: { pulse: AgentPulse }) {
  if (pulse.pending.length > 0) {
    return (
      <span className="topnav-badge topnav-badge-ask" title="Approvals waiting">
        {pulse.pending.length}
        <span className="sr-only"> approvals waiting</span>
      </span>
    )
  }
  if (pulse.active.length > 0) {
    return (
      <span className="topnav-badge topnav-badge-live" title="Agents running">
        {pulse.active.length}
        <span className="sr-only"> agents running</span>
      </span>
    )
  }
  return null
}

/** Top navigation: one menu per agent group and one wide Infrastructure panel. */
export default function TopNav({ pulse }: { pulse?: AgentPulse }) {
  const { pathname } = useLocation()
  const [open, setOpen] = useState<string | null>(null)
  const rootRef = useRef<HTMLElement>(null)

  const agentGroups = useMemo(() => NAV_GROUPS.filter((g) => !g.infra), [])
  const infraGroups = useMemo(() => NAV_GROUPS.filter((g) => g.infra), [])
  const infraActive = infraGroups.some((g) => pathInGroup(pathname, g))

  // A page change, Escape or a click elsewhere closes the open panel.
  useEffect(() => setOpen(null), [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null)
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(null)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open])

  const toggle = (key: string) => setOpen((cur) => (cur === key ? null : key))
  const close = () => setOpen(null)

  return (
    <nav ref={rootRef} className="topnav" aria-label="Main">
      {agentGroups.map((g) => {
        const active = pathInGroup(pathname, g)
        return (
          <div key={g.name} className="topnav-item">
            <button
              type="button"
              className={`topnav-trigger${active ? ' active' : ''}`}
              aria-expanded={open === g.name}
              aria-haspopup="true"
              onClick={() => toggle(g.name)}
            >
              {g.name}
              {g.name === 'Agents' && pulse ? <PulseBadge pulse={pulse} /> : null}
              <ChevronDown className="w-3.5 h-3.5" aria-hidden />
            </button>
            {open === g.name ? (
              <div className="topnav-panel" role="group" aria-label={g.name}>
                <GroupLinks group={g} onNavigate={close} />
              </div>
            ) : null}
          </div>
        )
      })}
      <div className="topnav-item">
        <button
          type="button"
          className={`topnav-trigger${infraActive ? ' active' : ''}`}
          aria-expanded={open === INFRA_KEY}
          aria-haspopup="true"
          onClick={() => toggle(INFRA_KEY)}
        >
          Infrastructure
          <ChevronDown className="w-3.5 h-3.5" aria-hidden />
        </button>
        {open === INFRA_KEY ? (
          <div className="topnav-panel topnav-panel-wide" role="group" aria-label="Infrastructure">
            {infraGroups.map((g) => (
              <div key={g.name} className="topnav-col">
                <div className="topnav-col-title">{g.compact}</div>
                <GroupLinks group={g} onNavigate={close} />
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </nav>
  )
}
