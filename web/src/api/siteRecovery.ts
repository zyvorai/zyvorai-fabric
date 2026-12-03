// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { apiGet, apiPost, apiPut, apiPostVoid, apiDelete } from './client'

export interface PriorityGroup {
  priority: number
  name: string
  vm_names: string[]
  startup_delay_secs?: number
}

export interface NetworkMapping {
  source_network: string
  target_network: string
  test_network?: string | null
}

export interface RecoveryPlan {
  id: string
  name: string
  description?: string | null
  source_site_id: string
  target_site_id: string
  priority_groups: PriorityGroup[]
  network_mappings: NetworkMapping[]
  rto_minutes?: number | null
  status: string
  last_tested?: string | null
  last_executed?: string | null
  created: string
  updated?: string | null
}

export interface RecoveryExecution {
  id: string
  plan_id: string
  plan_name: string
  execution_type: 'planned_migration' | 'disaster_recovery' | 'test_failover' | 'reprotect'
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'rolling_back'
  steps: Array<{
    step_number: number
    description: string
    vm_name?: string | null
    status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped'
    error?: string | null
  }>
  vms_recovered: number
  vms_failed: number
  rto_actual_minutes?: number | null
  started: string
  completed?: string | null
  error?: string | null
}

export interface DrDashboard {
  total_plans: number
  plans_tested: number
  plans_untested: number
  last_test_date?: string
  active_executions: number
  total_protected_vms: number
  total_unprotected_vms: number
  avg_rto_seconds: number
  avg_rpo_minutes: number
  sites: Array<{
    site_id: string
    site_name: string
    status: string
    protected_vms: number
    plans: number
  }>
  recent_executions: RecoveryExecution[]
}

const API_BASE = '/api'

// Recovery plans

export async function listPlans(): Promise<RecoveryPlan[]> {
  return apiGet<RecoveryPlan[]>(`${API_BASE}/site-recovery/plans`)
}

export async function createPlan(req: {
  name: string
  description?: string
  source_site_id: string
  target_site_id: string
  priority_groups: PriorityGroup[]
  network_mappings?: NetworkMapping[]
  rto_minutes?: number
}): Promise<RecoveryPlan> {
  return apiPost<RecoveryPlan>(`${API_BASE}/site-recovery/plans`, req)
}

export async function getPlan(id: string): Promise<RecoveryPlan> {
  return apiGet<RecoveryPlan>(`${API_BASE}/site-recovery/plans/${id}`)
}

export async function updatePlan(id: string, req: Partial<RecoveryPlan>): Promise<RecoveryPlan> {
  return apiPut<RecoveryPlan>(`${API_BASE}/site-recovery/plans/${id}`, req)
}

export async function deletePlan(id: string): Promise<void> {
  return apiDelete(`${API_BASE}/site-recovery/plans/${id}`)
}

// Plan executions

export async function executePlannedMigration(planId: string): Promise<RecoveryExecution> {
  return apiPost<RecoveryExecution>(`${API_BASE}/site-recovery/plans/${planId}/planned-migration`)
}

export async function executeDisasterRecovery(planId: string): Promise<RecoveryExecution> {
  return apiPost<RecoveryExecution>(`${API_BASE}/site-recovery/plans/${planId}/disaster-recovery`)
}

export async function executeTestFailover(planId: string): Promise<RecoveryExecution> {
  return apiPost<RecoveryExecution>(`${API_BASE}/site-recovery/plans/${planId}/test-failover`)
}

export async function listExecutions(planId?: string): Promise<RecoveryExecution[]> {
  const url = planId
    ? `${API_BASE}/site-recovery/executions?plan_id=${planId}`
    : `${API_BASE}/site-recovery/executions`
  return apiGet<RecoveryExecution[]>(url)
}

export async function getExecution(id: string): Promise<RecoveryExecution> {
  return apiGet<RecoveryExecution>(`${API_BASE}/site-recovery/executions/${id}`)
}

export async function cancelExecution(id: string): Promise<void> {
  return apiPostVoid(`${API_BASE}/site-recovery/executions/${id}/cancel`)
}

// Dashboard

export async function getDrDashboard(): Promise<DrDashboard> {
  return apiGet<DrDashboard>(`${API_BASE}/site-recovery/dashboard`)
}
