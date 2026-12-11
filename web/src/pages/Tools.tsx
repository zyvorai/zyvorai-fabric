// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { useCallback, useEffect, useState } from 'react'
import { listSkills, type SkillRecord } from '../api/agents'
import { listToolServers, type ToolServer } from '../api/agentGateway'
import { useAuth } from '../contexts/AuthContext'
import { formatUserError } from '../utils/apiError'

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

export default function Tools() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [skills, setSkills] = useState<SkillRecord[]>([])
  const [servers, setServers] = useState<ToolServer[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    const [s, t] = await Promise.allSettled([listSkills(), isAdmin ? listToolServers() : Promise.resolve({ items: [] as ToolServer[] })])
    if (s.status === 'fulfilled') setSkills(s.value.items ?? [])
    if (t.status === 'fulfilled') setServers(t.value.items ?? [])
    const failed = [s, t].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined
    setError(failed ? formatUserError(failed.reason) : null)
    setLoaded(true)
  }, [isAdmin])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <div className="space-y-6">
      <header>
        <h1 className="sn-page-title">Tools</h1>
        <p className="sn-page-sub">What agents can use beyond their own code: tool servers behind the broker, and reusable skills.</p>
      </header>

      {error ? (
        <div className="sn-note" role="alert">
          Some data could not be loaded: {error}
        </div>
      ) : null}

      <section className="glass-panel p-6">
        <h2 className="sn-section">Tool servers</h2>
        {!isAdmin ? (
          <p className="sn-empty">Tool servers can hold credentials, so only administrators can see them.</p>
        ) : servers.length === 0 ? (
          <p className="sn-empty">{loaded ? 'No tool servers are registered.' : 'Loading…'}</p>
        ) : (
          <div className="sn-table-wrap">
            <table className="sn-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Endpoint</th>
                  <th>Tools agents may call</th>
                  <th>Secret</th>
                  <th>Rate limit</th>
                </tr>
              </thead>
              <tbody>
                {servers.map((s) => (
                  <tr key={s.name}>
                    <td className="font-semibold">{s.name}</td>
                    <td>{hostOf(s.url)}</td>
                    <td>
                      {s.tools.length === 0 ? (
                        <span className="sn-pill sn-pill-idle">none callable</span>
                      ) : (
                        <span className="sn-tags">
                          {s.tools.map((t) => (
                            <code key={t}>{t}</code>
                          ))}
                        </span>
                      )}
                    </td>
                    <td>{s.credential ? <code>{s.credential}</code> : 'none'}</td>
                    <td>{s.max_calls_per_minute ? `${s.max_calls_per_minute}/min` : 'no limit'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="glass-panel p-6">
        <h2 className="sn-section">Skills</h2>
        {skills.length === 0 ? (
          <p className="sn-empty">{loaded ? 'No skills are published.' : 'Loading…'}</p>
        ) : (
          <ul className="sn-skills">
            {skills.map((s) => (
              <li key={`${s.name}@${s.version}`}>
                <div>
                  <strong>{s.name}</strong>
                  <span className="sn-table-sub">{s.description || 'No description'}</span>
                </div>
                <span className="sn-pill sn-pill-idle">{s.scope ? `scope: ${s.scope}` : 'every agent'}</span>
                <span className="sn-row-meta">
                  {s.files.length} file{s.files.length === 1 ? '' : 's'}
                  {s.files.some((f) => f.executable) ? ' · runs scripts' : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
