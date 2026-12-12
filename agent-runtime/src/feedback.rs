// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Feedback on finished runs, and turning a run into a regression case.
//!
//! A person rates a run up or down and may write what a good answer would have
//! said. "Save as eval" then copies the run's input into an eval set with checks
//! that the same input must pass from now on. Checks stay deterministic (see
//! `evals`), so a failing case after an agent change is a real regression.

use crate::{
    app::{ApiError, ApiResult},
    authz::Principal,
    evals::{self, Check, EvalCase, EvalSet},
    model::{SessionRecord, SessionStatus},
    store::atomic_write,
    AppState,
};
use axum::{
    extract::{Extension, Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{path::PathBuf, sync::Arc};
use tokio::sync::RwLock;
use uuid::Uuid;

const MAX_NOTE: usize = 1000;
const MAX_CORRECTION: usize = 2000;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Rating {
    Up,
    Down,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeedbackRecord {
    pub id: Uuid,
    pub session_id: Uuid,
    pub agent: String,
    pub agent_version: String,
    pub rating: Rating,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// Text a good answer contains. Becomes a `contains` check when the run is saved as an eval case.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub correction: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_id: Option<String>,
    pub at: DateTime<Utc>,
}

pub struct FeedbackStore {
    path: PathBuf,
    records: RwLock<Vec<FeedbackRecord>>,
}

impl FeedbackStore {
    pub async fn open(root: &std::path::Path) -> anyhow::Result<Self> {
        let path = root.join("feedback.json");
        let records = match tokio::fs::read(&path).await {
            Ok(raw) => serde_json::from_slice(&raw)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(e.into()),
        };
        Ok(Self {
            path,
            records: RwLock::new(records),
        })
    }

    /// A person's latest rating of a run replaces their earlier one; ratings by others stay.
    pub async fn put(&self, record: FeedbackRecord) -> anyhow::Result<()> {
        let mut records = self.records.write().await;
        let mut next = records.clone();
        next.retain(|r| !(r.session_id == record.session_id && r.user_id == record.user_id));
        next.push(record);
        atomic_write(&self.path, &serde_json::to_vec_pretty(&next)?).await?;
        *records = next;
        Ok(())
    }

    pub async fn for_session(&self, session_id: Uuid) -> Vec<FeedbackRecord> {
        let mut out: Vec<_> = self
            .records
            .read()
            .await
            .iter()
            .filter(|r| r.session_id == session_id)
            .cloned()
            .collect();
        out.sort_by_key(|r| r.at);
        out
    }

    /// Newest first, optionally one agent's and/or one rating.
    pub async fn list(&self, agent: Option<&str>, rating: Option<Rating>) -> Vec<FeedbackRecord> {
        let mut out: Vec<_> = self
            .records
            .read()
            .await
            .iter()
            .filter(|r| agent.is_none_or(|a| r.agent == a) && rating.is_none_or(|g| r.rating == g))
            .cloned()
            .collect();
        out.sort_by_key(|r| std::cmp::Reverse(r.at));
        out
    }
}

/// Builds the case a run becomes. A run that finished must still finish; a correction becomes a
/// `contains` check; a good run also may not cost more than twice what it did.
pub fn case_from_run(
    session: &SessionRecord,
    cost: f64,
    feedback: Option<&FeedbackRecord>,
    name: Option<&str>,
) -> Result<EvalCase, String> {
    let correction = feedback
        .and_then(|f| f.correction.as_deref())
        .map(str::trim)
        .filter(|c| !c.is_empty());
    let rated_down = feedback.is_some_and(|f| f.rating == Rating::Down);
    if rated_down && session.status == SessionStatus::Completed && correction.is_none() {
        return Err(
            "a completed run rated down needs a correction: the text a good answer contains".into(),
        );
    }
    let mut checks = vec![Check::Completed];
    if let Some(text) = correction {
        checks.push(Check::Contains {
            text: text.to_string(),
        });
    } else if !rated_down && cost > 0.0 && cost.is_finite() {
        checks.push(Check::MaxCost {
            usd: ((cost * 2.0).max(0.01) * 10_000.0).ceil() / 10_000.0,
        });
    }
    let name = name
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("run {}", &session.id.to_string()[..8]));
    Ok(EvalCase {
        name,
        input: session.input.clone(),
        checks,
    })
}

#[derive(Debug, Deserialize)]
pub(crate) struct FeedbackRequest {
    rating: Rating,
    #[serde(default)]
    note: Option<String>,
    #[serde(default)]
    correction: Option<String>,
    /// Who rated, as stamped by the gateway. Only the operator token may set it; a user token is always itself.
    #[serde(default)]
    user_id: Option<String>,
}

fn trimmed(value: Option<String>, max: usize, what: &str) -> ApiResult<Option<String>> {
    let value = value
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    if value.as_deref().is_some_and(|v| v.chars().count() > max) {
        return Err(ApiError::bad_request(format!(
            "{what} is at most {max} characters"
        )));
    }
    Ok(value)
}

pub(crate) async fn post_feedback(
    State(state): State<Arc<AppState>>,
    Extension(principal): Extension<Principal>,
    Path(id): Path<Uuid>,
    Json(req): Json<FeedbackRequest>,
) -> ApiResult<(StatusCode, Json<FeedbackRecord>)> {
    let session = state
        .store
        .get_session(id)
        .await
        .ok_or_else(|| ApiError::not_found("session not found"))?;
    if !session.status.is_terminal() {
        return Err(ApiError::conflict("rate a run once it has ended"));
    }
    let record = FeedbackRecord {
        id: Uuid::new_v4(),
        session_id: id,
        agent: session.agent,
        agent_version: session.agent_version,
        rating: req.rating,
        note: trimmed(req.note, MAX_NOTE, "note")?,
        correction: trimmed(req.correction, MAX_CORRECTION, "correction")?,
        user_id: principal.user().map(str::to_string).or(req.user_id),
        at: Utc::now(),
    };
    state
        .store
        .feedback
        .put(record.clone())
        .await
        .map_err(ApiError::internal)?;
    Ok((StatusCode::CREATED, Json(record)))
}

pub(crate) async fn get_feedback(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
) -> Json<Value> {
    Json(json!({ "items": state.store.feedback.for_session(id).await }))
}

#[derive(Debug, Deserialize)]
pub(crate) struct ListQuery {
    agent: Option<String>,
    rating: Option<Rating>,
}

pub(crate) async fn list_feedback(
    State(state): State<Arc<AppState>>,
    Query(q): Query<ListQuery>,
) -> Json<Value> {
    Json(json!({ "items": state.store.feedback.list(q.agent.as_deref(), q.rating).await }))
}

#[derive(Debug, Deserialize)]
pub(crate) struct SaveRequest {
    /// Add to this set; when absent a new set is made for the run's agent.
    #[serde(default)]
    eval_id: Option<Uuid>,
    /// Name of the new set (ignored when `eval_id` is given).
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    case_name: Option<String>,
}

pub(crate) async fn save_as_eval(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<SaveRequest>,
) -> ApiResult<(StatusCode, Json<EvalSet>)> {
    let session = state
        .store
        .get_session(id)
        .await
        .ok_or_else(|| ApiError::not_found("session not found"))?;
    if !session.status.is_terminal() {
        return Err(ApiError::conflict("save a run once it has ended"));
    }
    let events = state
        .store
        .events_after(id, 0)
        .await
        .map_err(ApiError::internal)?;
    let (_, cost) = evals::final_result(&events);
    let feedback = state.store.feedback.for_session(id).await;
    let case = case_from_run(&session, cost, feedback.last(), req.case_name.as_deref())
        .map_err(ApiError::bad_request)?;
    if let Some(eval_id) = req.eval_id {
        let mut set = state
            .store
            .get_eval(eval_id)
            .await
            .ok_or_else(|| ApiError::not_found("eval not found"))?;
        if set.agent != session.agent {
            return Err(ApiError::bad_request(format!(
                "this eval targets {}, the run is from {}",
                set.agent, session.agent
            )));
        }
        if set.cases.iter().any(|c| c.name == case.name) {
            return Err(ApiError::conflict(
                "a case with this name is already in the set",
            ));
        }
        set.cases.push(case);
        evals::validate(&set.name, &set.cases).map_err(ApiError::bad_request)?;
        state
            .store
            .save_eval(set.clone())
            .await
            .map_err(ApiError::internal)?;
        return Ok((StatusCode::OK, Json(set)));
    }
    let set = EvalSet {
        id: Uuid::new_v4(),
        name: req
            .name
            .as_deref()
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("{} regression cases", session.agent)),
        agent: session.agent.clone(),
        cases: vec![case],
        created_at: Utc::now(),
        nightly: false,
    };
    evals::validate(&set.name, &set.cases).map_err(ApiError::bad_request)?;
    state
        .store
        .save_eval(set.clone())
        .await
        .map_err(ApiError::internal)?;
    Ok((StatusCode::CREATED, Json(set)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::SessionRecord;

    fn session(status: SessionStatus) -> SessionRecord {
        let mut s: SessionRecord = serde_json::from_value(json!({
            "id": Uuid::new_v4(), "agent": "billing", "agent_version": "v1",
            "sandbox_id": Uuid::new_v4(), "status": "completed",
            "input": {"prompt": "total these"},
            "created_at": Utc::now(), "updated_at": Utc::now(),
            "last_event_seq": 0, "guest_event_cursor": 0, "capability_token": "x"
        }))
        .unwrap();
        s.status = status;
        s
    }

    fn feedback(rating: Rating, correction: Option<&str>) -> FeedbackRecord {
        FeedbackRecord {
            id: Uuid::new_v4(),
            session_id: Uuid::new_v4(),
            agent: "billing".into(),
            agent_version: "v1".into(),
            rating,
            note: None,
            correction: correction.map(str::to_string),
            user_id: None,
            at: Utc::now(),
        }
    }

    #[test]
    fn a_good_run_must_still_finish_and_stay_within_twice_its_cost() {
        let s = session(SessionStatus::Completed);
        let case = case_from_run(&s, 0.04, Some(&feedback(Rating::Up, None)), None).unwrap();
        assert_eq!(case.input, json!({"prompt": "total these"}));
        assert_eq!(
            case.checks,
            vec![Check::Completed, Check::MaxCost { usd: 0.08 }]
        );
        assert!(case.name.starts_with("run "));
    }

    #[test]
    fn a_correction_becomes_a_contains_check() {
        let s = session(SessionStatus::Completed);
        let case = case_from_run(
            &s,
            0.5,
            Some(&feedback(Rating::Down, Some("  total is 42  "))),
            Some("totals"),
        )
        .unwrap();
        assert_eq!(case.name, "totals");
        assert_eq!(
            case.checks,
            vec![
                Check::Completed,
                Check::Contains {
                    text: "total is 42".into()
                }
            ]
        );
    }

    #[test]
    fn a_completed_run_rated_down_without_a_correction_is_refused() {
        let s = session(SessionStatus::Completed);
        let err = case_from_run(&s, 0.0, Some(&feedback(Rating::Down, None)), None).unwrap_err();
        assert!(err.contains("correction"), "{err}");
    }

    #[test]
    fn a_failed_run_rated_down_becomes_a_must_finish_case() {
        let s = session(SessionStatus::Failed);
        let case = case_from_run(&s, 0.3, Some(&feedback(Rating::Down, None)), None).unwrap();
        assert_eq!(case.checks, vec![Check::Completed]);
    }

    #[test]
    fn every_case_it_builds_passes_set_validation() {
        let s = session(SessionStatus::Completed);
        let case = case_from_run(&s, 0.0, None, None).unwrap();
        assert!(evals::validate("set", &[case]).is_ok());
    }

    #[tokio::test]
    async fn a_second_rating_by_the_same_person_replaces_the_first() {
        let dir = tempfile::tempdir().unwrap();
        let store = FeedbackStore::open(dir.path()).await.unwrap();
        let sid = Uuid::new_v4();
        let mut a = feedback(Rating::Up, None);
        a.session_id = sid;
        a.user_id = Some("u1".into());
        store.put(a.clone()).await.unwrap();
        let mut b = a.clone();
        b.id = Uuid::new_v4();
        b.rating = Rating::Down;
        store.put(b).await.unwrap();
        let mut other = a.clone();
        other.id = Uuid::new_v4();
        other.user_id = Some("u2".into());
        store.put(other).await.unwrap();
        let all = store.for_session(sid).await;
        assert_eq!(all.len(), 2);
        assert_eq!(store.list(None, Some(Rating::Down)).await.len(), 1);
        let reopened = FeedbackStore::open(dir.path()).await.unwrap();
        assert_eq!(reopened.for_session(sid).await.len(), 2);
    }
}
