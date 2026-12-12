// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Kill switch: stop every agent at once, or pause one agent.
//!
//! A halt is stored on disk, so it survives a restart. While it is set, no new
//! session starts (HTTP 423, whether it came from a person, a schedule or a
//! trigger). Setting it also cancels the sessions that are running, unless the
//! caller asks to let them finish. Clearing it is a separate, explicit step.

use crate::{
    app::{self, ApiError, ApiResult},
    audit::AuditPhase,
    store::atomic_write,
    AppState,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::BTreeMap, path::PathBuf, sync::Arc};
use tokio::sync::RwLock;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HaltInfo {
    pub reason: String,
    pub at: DateTime<Utc>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
pub struct HaltState {
    /// Set when every agent is stopped.
    #[serde(default)]
    pub all: Option<HaltInfo>,
    /// Agents paused by name.
    #[serde(default)]
    pub agents: BTreeMap<String, HaltInfo>,
}

pub struct HaltStore {
    path: PathBuf,
    state: RwLock<HaltState>,
}

impl HaltStore {
    pub async fn open(root: &std::path::Path) -> anyhow::Result<Self> {
        let path = root.join("halt.json");
        let state = match tokio::fs::read(&path).await {
            Ok(raw) => serde_json::from_slice(&raw)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => HaltState::default(),
            Err(e) => return Err(e.into()),
        };
        Ok(Self {
            path,
            state: RwLock::new(state),
        })
    }

    pub async fn snapshot(&self) -> HaltState {
        self.state.read().await.clone()
    }

    /// Why this agent may not start a session, if it may not.
    pub async fn blocked(&self, agent: &str) -> Option<String> {
        let state = self.state.read().await;
        if let Some(info) = &state.all {
            return Some(format!("all agents are halted: {}", info.reason));
        }
        state
            .agents
            .get(agent)
            .map(|info| format!("agent {agent} is paused: {}", info.reason))
    }

    async fn change(&self, f: impl FnOnce(&mut HaltState)) -> anyhow::Result<HaltState> {
        let mut state = self.state.write().await;
        let mut next = state.clone();
        f(&mut next);
        atomic_write(&self.path, &serde_json::to_vec_pretty(&next)?).await?;
        *state = next.clone();
        Ok(next)
    }

    pub async fn halt_all(&self, reason: String) -> anyhow::Result<HaltState> {
        self.change(|s| {
            s.all = Some(HaltInfo {
                reason,
                at: Utc::now(),
            })
        })
        .await
    }

    pub async fn resume_all(&self) -> anyhow::Result<HaltState> {
        self.change(|s| s.all = None).await
    }

    pub async fn pause_agent(&self, agent: &str, reason: String) -> anyhow::Result<HaltState> {
        self.change(|s| {
            s.agents.insert(
                agent.to_string(),
                HaltInfo {
                    reason,
                    at: Utc::now(),
                },
            );
        })
        .await
    }

    pub async fn resume_agent(&self, agent: &str) -> anyhow::Result<HaltState> {
        self.change(|s| {
            s.agents.remove(agent);
        })
        .await
    }
}

#[derive(Debug, Default, Deserialize)]
pub struct HaltRequest {
    #[serde(default)]
    pub reason: Option<String>,
    /// Cancel the sessions that are running now. Defaults to true; false lets them finish.
    #[serde(default = "yes")]
    pub cancel_running: bool,
}

fn yes() -> bool {
    true
}

fn reason_of(req: &HaltRequest) -> ApiResult<String> {
    let reason = req.reason.as_deref().unwrap_or("").trim();
    if reason.chars().count() > 300 {
        return Err(ApiError::bad_request("reason is at most 300 characters"));
    }
    Ok(if reason.is_empty() {
        "stopped by an operator".to_string()
    } else {
        reason.to_string()
    })
}

/// Cancels every non-terminal session (of one agent when `agent` is given).
/// Returns how many were cancelled; a session that ends on its own meanwhile is skipped.
async fn cancel_running(state: &Arc<AppState>, agent: Option<&str>) -> usize {
    let mut cancelled = 0;
    for session in state.store.list_sessions().await {
        if session.status.is_terminal() || agent.is_some_and(|a| session.agent != a) {
            continue;
        }
        if app::cancel_session(State(state.clone()), Path(session.id))
            .await
            .is_ok()
        {
            cancelled += 1;
        }
    }
    cancelled
}

async fn record(state: &AppState, action: &str, subject: Option<String>, detail: Value) {
    if let Err(error) = state
        .store
        .audit
        .append(None, AuditPhase::Performed, action, subject, detail)
        .await
    {
        tracing::error!(%error, "failed to write halt audit entry");
    }
}

pub(crate) async fn get_halt(State(state): State<Arc<AppState>>) -> Json<HaltState> {
    Json(state.store.halt.snapshot().await)
}

pub(crate) async fn set_halt(
    State(state): State<Arc<AppState>>,
    body: Option<Json<HaltRequest>>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let req = body.map(|Json(r)| r).unwrap_or_default();
    let reason = reason_of(&req)?;
    // Block new sessions first, then cancel, so nothing starts in between.
    let halt = state
        .store
        .halt
        .halt_all(reason.clone())
        .await
        .map_err(ApiError::internal)?;
    let cancelled = if req.cancel_running {
        cancel_running(&state, None).await
    } else {
        0
    };
    record(
        &state,
        "halt.all",
        None,
        json!({ "reason": reason, "cancelled": cancelled }),
    )
    .await;
    Ok((
        StatusCode::OK,
        Json(json!({ "halt": halt, "cancelled": cancelled })),
    ))
}

pub(crate) async fn clear_halt(State(state): State<Arc<AppState>>) -> ApiResult<Json<HaltState>> {
    let halt = state
        .store
        .halt
        .resume_all()
        .await
        .map_err(ApiError::internal)?;
    record(&state, "halt.resume_all", None, json!({})).await;
    Ok(Json(halt))
}

pub(crate) async fn pause_agent(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
    body: Option<Json<HaltRequest>>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    if state.store.get_agent(&name).await.is_none() {
        return Err(ApiError::not_found("agent not found"));
    }
    let req = body.map(|Json(r)| r).unwrap_or_default();
    let reason = reason_of(&req)?;
    let halt = state
        .store
        .halt
        .pause_agent(&name, reason.clone())
        .await
        .map_err(ApiError::internal)?;
    let cancelled = if req.cancel_running {
        cancel_running(&state, Some(&name)).await
    } else {
        0
    };
    record(
        &state,
        "halt.agent",
        Some(name),
        json!({ "reason": reason, "cancelled": cancelled }),
    )
    .await;
    Ok((
        StatusCode::OK,
        Json(json!({ "halt": halt, "cancelled": cancelled })),
    ))
}

pub(crate) async fn resume_agent(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
) -> ApiResult<Json<HaltState>> {
    let halt = state
        .store
        .halt
        .resume_agent(&name)
        .await
        .map_err(ApiError::internal)?;
    record(&state, "halt.resume_agent", Some(name), json!({})).await;
    Ok(Json(halt))
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn store() -> (HaltStore, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        (HaltStore::open(dir.path()).await.unwrap(), dir)
    }

    #[tokio::test]
    async fn nothing_is_blocked_until_a_halt_is_set() {
        let (halt, _dir) = store().await;
        assert!(halt.blocked("billing").await.is_none());
    }

    #[tokio::test]
    async fn a_global_halt_blocks_every_agent_until_resumed() {
        let (halt, _dir) = store().await;
        halt.halt_all("incident 42".into()).await.unwrap();
        let why = halt.blocked("billing").await.unwrap();
        assert!(why.contains("incident 42"), "{why}");
        assert!(halt.blocked("other").await.is_some());
        halt.resume_all().await.unwrap();
        assert!(halt.blocked("billing").await.is_none());
    }

    #[tokio::test]
    async fn pausing_one_agent_leaves_the_others_running() {
        let (halt, _dir) = store().await;
        halt.pause_agent("billing", "bad prompt".into())
            .await
            .unwrap();
        assert!(halt.blocked("billing").await.unwrap().contains("paused"));
        assert!(halt.blocked("other").await.is_none());
        halt.resume_agent("billing").await.unwrap();
        assert!(halt.blocked("billing").await.is_none());
    }

    #[tokio::test]
    async fn a_halt_survives_a_restart() {
        let (halt, dir) = store().await;
        halt.halt_all("maintenance".into()).await.unwrap();
        halt.pause_agent("billing", "x".into()).await.unwrap();
        let reopened = HaltStore::open(dir.path()).await.unwrap();
        let state = reopened.snapshot().await;
        assert_eq!(state.all.unwrap().reason, "maintenance");
        assert!(state.agents.contains_key("billing"));
    }
}
