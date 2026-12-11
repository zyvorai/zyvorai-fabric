// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { FormEvent, useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { Eye, EyeOff } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { formatUserError } from '../utils/apiError'
import FabricMark from '../components/FabricMark'
import { AuthShell } from '../components/auth/AuthShell'
import { AuthArrowSubmit, AuthCheckbox, AuthError, FloatingInput } from '../components/auth/AuthFields'

export type FabricInstanceInfo = {
  product: string
  product_id: string
  version: string
  hostname: string
  deploy_mode: string
  deploy_label: string
  kubernetes: boolean
  kubernetes_namespace?: string | null
  listen?: string | null
}

const SAVE_KEY = 'zyvor-fabric-saved-login'

function inferDeployFromBrowser(): Pick<
  FabricInstanceInfo,
  'deploy_mode' | 'deploy_label' | 'kubernetes'
> {
  const port = window.location.port
  if (port === '30095') {
    return {
      deploy_mode: 'kubernetes',
      deploy_label: 'Kubernetes · NodePort 30095',
      kubernetes: true,
    }
  }
  if (port === '9095' || port === '') {
    return {
      deploy_mode: 'host',
      deploy_label: 'Host service · :9095',
      kubernetes: false,
    }
  }
  return {
    deploy_mode: 'unknown',
    deploy_label: `Web · :${port || 'default'}`,
    kubernetes: false,
  }
}

async function fetchInstance(): Promise<FabricInstanceInfo> {
  const fallbackHost = window.location.hostname || 'localhost'
  const inferred = inferDeployFromBrowser()
  try {
    const res = await fetch('/api/instance', { credentials: 'same-origin' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as Partial<FabricInstanceInfo>
    return {
      product: data.product || 'Zyvor Fabric',
      product_id: data.product_id || 'zyvor-fabric',
      version: data.version || '',
      hostname: data.hostname || fallbackHost,
      deploy_mode: data.deploy_mode || inferred.deploy_mode,
      deploy_label: data.deploy_label || inferred.deploy_label,
      kubernetes: Boolean(data.kubernetes ?? inferred.kubernetes),
      kubernetes_namespace: data.kubernetes_namespace ?? null,
      listen: data.listen ?? null,
    }
  } catch {
    return {
      product: 'Zyvor Fabric',
      product_id: 'zyvor-fabric',
      version: '',
      hostname: fallbackHost,
      ...inferred,
      kubernetes_namespace: null,
      listen: null,
    }
  }
}

export default function SignIn() {
  const { login, isAuthenticated, loading } = useAuth()
  const navigate = useNavigate()

  const saved = (() => {
    try {
      const raw = localStorage.getItem(SAVE_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as { username?: string }
      return { username: parsed?.username || '' }
    } catch {
      return null
    }
  })()

  const [username, setUsername] = useState(saved?.username || '')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(!!saved?.username)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [instance, setInstance] = useState<FabricInstanceInfo | null>(null)

  useEffect(() => {
    let alive = true
    fetchInstance().then((info) => {
      if (alive) setInstance(info)
    })
    return () => {
      alive = false
    }
  }, [])

  if (!loading && isAuthenticated) {
    return <Navigate to="/app" replace />
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!username.trim() || !password) return
    setError(null)
    setSubmitting(true)
    try {
      await login(username.trim(), password)
      if (rememberMe) {
        localStorage.setItem(SAVE_KEY, JSON.stringify({ username: username.trim() }))
      } else {
        localStorage.removeItem(SAVE_KEY)
      }
      navigate('/app', { replace: true })
    } catch (err) {
      setError(formatUserError(err))
    } finally {
      setSubmitting(false)
    }
  }

  const aside = instance ? (
    <details>
      <summary>About this system</summary>
      <dl>
        <dt>Project</dt>
        <dd>{instance.product}</dd>
        <dt>System</dt>
        <dd>
          {instance.hostname}
          {instance.listen ? ` · ${instance.listen}` : ''}
        </dd>
        <dt>Deploy</dt>
        <dd>
          {instance.deploy_label}
          {instance.kubernetes_namespace ? ` · ${instance.kubernetes_namespace}` : ''}
        </dd>
        {instance.version ? (
          <>
            <dt>Version</dt>
            <dd>v{instance.version}</dd>
          </>
        ) : null}
      </dl>
      <p>
        {instance.kubernetes ? (
          <>
            Password: Secret <code>zyvor-fabric-secrets</code> (<code>kubectl get secret … -o jsonpath=…</code>).
          </>
        ) : (
          <>
            Password: <code>/var/lib/zyvor-fabricd/.admin_password</code>
          </>
        )}
      </p>
    </details>
  ) : null

  return (
    <AuthShell
      logo={
        <a href="https://zyvor.dev" target="_blank" rel="noopener noreferrer" aria-label="zyvor.dev" className="inline-flex items-center gap-2">
          <FabricMark className="w-8 h-8" />
          <span className="text-[1.05rem] font-semibold text-[var(--zf-ink)] tracking-[-0.02em]">Zyvor Fabric</span>
        </a>
      }
      title="Sign in to Zyvor Fabric"
      subtitle="Private cloud. One daemon."
      aside={aside}
    >
      <form onSubmit={onSubmit} autoComplete="on" aria-label="Sign in" noValidate>
        {error ? <AuthError message={error} /> : null}
        <FloatingInput
          id="username"
          name="username"
          type="text"
          label="Username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={!saved?.username}
          required
          disabled={submitting}
        />
        <FloatingInput
          id="password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          label="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          autoFocus={!!saved?.username}
          required
          disabled={submitting}
          trailing={
            <>
              <button
                type="button"
                className="auth-reveal"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
              <AuthArrowSubmit label="Sign in" loading={submitting} disabled={!username.trim() || !password} />
            </>
          }
        />
        <AuthCheckbox
          checked={rememberMe}
          onChange={(checked) => {
            setRememberMe(checked)
            if (!checked) localStorage.removeItem(SAVE_KEY)
          }}
          label="Remember my username"
        />
      </form>
    </AuthShell>
  )
}
