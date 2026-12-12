// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Shadow runs: replay what an agent really did on one of its stored versions, and compare.
//!
//! Pick a version (usually the one about to go live, or the one you might roll back to). The runtime takes the
//! inputs of the agent's recent finished runs on *other* versions, runs each again on the chosen version, and sets
//! the new outcome beside the old: still completes, newly fails, answer changed, cost moved. Shadow sessions are
//! marked so the egress broker refuses their writes: a replay cannot send the same email twice. A tool that must
//! write (every MCP `tools/call` is a POST) shows up as a failure, which is the honest result of a read-only replay.

use crate::{
    app::{self, ApiError, ApiResult},
    model::{CreateSessionRequest, SessionStatus},
    store::atomic_write,
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashSet, path::PathBuf, sync::Arc, time::Duration};
use tokio::sync::RwLock;
use uuid::Uuid;

pub const DEFAULT_LIMIT: usize = 10;
pub const MAX_LIMIT: usize = 20;
const KEEP_RUNS: usize = 50;
const CASE_TIMEOUT: Duration = Duration::from_secs(600);
const POLL: Duration = Duration::from_secs(2);
/// Answers at least this similar (word overlap) count as the same.
pub const SAME_AT: f64 = 0.9;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Verdict {
    /// Both finished and the answers match closely.
    Same,
    /// Both finished and the answers differ.
    Changed,
    /// The old run finished and the new one did not.
    Regressed,
    /// The old run did not finish and the new one did.
    Improved,
    /// Neither finished.
    Unchanged,
    /// The replay could not run (no session, timeout).
    Error,
}

/// What one run left behind.
#[derive(Debug, Clone)]
pub struct Outcome {
    pub status: SessionStatus,
    pub text: String,
    pub cost: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Comparison {
    pub verdict: Verdict,
    pub similarity: Option<f64>,
    pub cost_ratio: Option<f64>,
}

fn words(text: &str) -> HashSet<String> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_lowercase)
        .collect()
}

/// Word-overlap (Jaccard) between two answers: 1.0 for the same words, 0.0 for none shared. Two empty answers are the same.
pub fn similarity(a: &str, b: &str) -> f64 {
    let (a, b) = (words(a), words(b));
    if a.is_empty() && b.is_empty() {
        return 1.0;
    }
    a.intersection(&b).count() as f64 / a.union(&b).count() as f64
}

pub fn compare(baseline: &Outcome, candidate: &Outcome) -> Comparison {
    let done = |o: &Outcome| o.status == SessionStatus::Completed;
    let cost_ratio = (baseline.cost > 0.0).then(|| candidate.cost / baseline.cost);
    let (verdict, similarity) = match (done(baseline), done(candidate)) {
        (true, false) => (Verdict::Regressed, None),
        (false, true) => (Verdict::Improved, None),
        (false, false) => (Verdict::Unchanged, None),
        (true, true) => {
            let s = similarity(&baseline.text, &candidate.text);
            (
                if s >= SAME_AT {
                    Verdict::Same
                } else {
                    Verdict::Changed
                },
                Some(s),
            )
        }
    };
    Comparison {
        verdict,
        similarity,
        cost_ratio,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShadowItem {
    pub baseline_session: Uuid,
    pub baseline_version: String,
    pub baseline_status: SessionStatus,
    pub baseline_cost: f64,
    #[serde(default)]
    pub candidate_session: Option<Uuid>,
    #[serde(default)]
    pub candidate_status: Option<SessionStatus>,
    pub candidate_cost: f64,
    pub verdict: Verdict,
    #[serde(default)]
    pub similarity: Option<f64>,
    #[serde(default)]
    pub cost_ratio: Option<f64>,
    /// Why the replay could not run, or what the candidate hit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ShadowStatus {
    Running,
    Done,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShadowRun {
    pub id: Uuid,
    pub agent: String,
    pub candidate_version: String,
    pub status: ShadowStatus,
    pub started_at: DateTime<Utc>,
    #[serde(default)]
    pub finished_at: Option<DateTime<Utc>>,
    pub total: usize,
    pub items: Vec<ShadowItem>,
}

impl ShadowRun {
    pub fn count(&self, verdict: Verdict) -> usize {
        self.items.iter().filter(|i| i.verdict == verdict).count()
    }
}

pub struct ShadowStore {
    path: PathBuf,
    runs: RwLock<Vec<ShadowRun>>,
}

impl ShadowStore {
    /// A run left `running` by a restart can never finish: it is closed with what it has.
    pub async fn open(root: &std::path::Path) -> anyhow::Result<Self> {
        let path = root.join("shadow_runs.json");
        let mut runs: Vec<ShadowRun> = match tokio::fs::read(&path).await {
            Ok(raw) => serde_json::from_slice(&raw)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(e) => return Err(e.into()),
        };
        for run in runs
            .iter_mut()
            .filter(|r| r.status == ShadowStatus::Running)
        {
            run.status = ShadowStatus::Done;
            run.finished_at = Some(Utc::now());
        }
        Ok(Self {
            path,
            runs: RwLock::new(runs),
        })
    }

    pub async fn save(&self, run: ShadowRun) -> anyhow::Result<()> {
        let mut runs = self.runs.write().await;
        let mut next = runs.clone();
        match next.iter_mut().find(|r| r.id == run.id) {
            Some(slot) => *slot = run,
            None => next.push(run),
        }
        next.sort_by_key(|r| r.started_at);
        let drop = next.len().saturating_sub(KEEP_RUNS);
        next.drain(..drop);
        atomic_write(&self.path, &serde_json::to_vec_pretty(&next)?).await?;
        *runs = next;
        Ok(())
    }

    pub async fn get(&self, id: Uuid) -> Option<ShadowRun> {
        self.runs.read().await.iter().find(|r| r.id == id).cloned()
    }

    /// Newest first.
    pub async fn list(&self, agent: Option<&str>) -> Vec<ShadowRun> {
        let mut out: Vec<_> = self
            .runs
            .read()
            .await
            .iter()
            .filter(|r| agent.is_none_or(|a| r.agent == a))
            .cloned()
            .collect();
        out.sort_by_key(|r| std::cmp::Reverse(r.started_at));
        out
    }
}

#[derive(Debug, Deserialize)]
pub(crate) struct StartRequest {
    version: String,
    #[serde(default)]
    limit: Option<usize>,
}

async fn outcome_of(state: &AppState, id: Uuid, status: SessionStatus) -> Outcome {
    let events = state.store.events_after(id, 0).await.unwrap_or_default();
    let (result, cost) = crate::evals::final_result(&events);
    Outcome {
        status,
        text: crate::evals::text_of(&result),
        cost,
    }
}

async fn replay(
    state: &Arc<AppState>,
    run_id: Uuid,
    n: usize,
    candidate: &crate::model::AgentRecord,
    baseline: &crate::model::SessionRecord,
    base: Outcome,
) -> ShadowItem {
    let mut item = ShadowItem {
        baseline_session: baseline.id,
        baseline_version: baseline.agent_version.clone(),
        baseline_status: baseline.status,
        baseline_cost: base.cost,
        candidate_session: None,
        candidate_status: None,
        candidate_cost: 0.0,
        verdict: Verdict::Error,
        similarity: None,
        cost_ratio: None,
        note: None,
    };
    let req = CreateSessionRequest {
        agent: candidate.name.clone(),
        input: baseline.input.clone(),
        ttl_seconds: None,
        request_id: Some(format!("shadow-{run_id}-{n}")),
        start_policy: Default::default(),
        parent_session_id: None,
        user_id: baseline.user_id.clone(),
    };
    let id = match app::create_session_for(state.clone(), req, Some(candidate.clone()), true).await
    {
        Ok((_, Json(view))) => view.id,
        Err(e) => {
            item.note = Some(e.message().to_string());
            return item;
        }
    };
    item.candidate_session = Some(id);
    let deadline = tokio::time::Instant::now() + CASE_TIMEOUT;
    loop {
        let Some(session) = state.store.get_session(id).await else {
            item.note = Some("the replay session disappeared".into());
            return item;
        };
        if session.status.is_terminal() {
            let cand = outcome_of(state, id, session.status).await;
            let c = compare(&base, &cand);
            item.candidate_status = Some(cand.status);
            item.candidate_cost = cand.cost;
            item.verdict = c.verdict;
            item.similarity = c.similarity;
            item.cost_ratio = c.cost_ratio;
            item.note = session.error;
            return item;
        }
        if tokio::time::Instant::now() >= deadline {
            item.note = Some("timed out after 10 minutes".into());
            return item;
        }
        tokio::time::sleep(POLL).await;
    }
}

async fn run_shadow(
    state: Arc<AppState>,
    mut run: ShadowRun,
    candidate: crate::model::AgentRecord,
    picks: Vec<crate::model::SessionRecord>,
) {
    for (n, baseline) in picks.iter().enumerate() {
        let base = outcome_of(&state, baseline.id, baseline.status).await;
        let item = replay(&state, run.id, n, &candidate, baseline, base).await;
        run.items.push(item);
        let _ = state.store.shadow.save(run.clone()).await;
    }
    run.status = ShadowStatus::Done;
    run.finished_at = Some(Utc::now());
    let _ = state.store.shadow.save(run).await;
}

/// The finished runs of `agent` on other versions to replay: newest first, shadow runs excluded.
pub fn pick_baselines(
    sessions: &[crate::model::SessionRecord],
    agent: &str,
    candidate_version: &str,
    limit: usize,
) -> Vec<crate::model::SessionRecord> {
    let mut picks: Vec<_> = sessions
        .iter()
        .filter(|s| {
            s.agent == agent
                && !s.shadow
                && s.agent_version != candidate_version
                && matches!(s.status, SessionStatus::Completed | SessionStatus::Failed)
        })
        .cloned()
        .collect();
    picks.sort_by_key(|s| std::cmp::Reverse(s.created_at));
    picks.truncate(limit);
    picks
}

pub(crate) async fn start_shadow(
    State(state): State<Arc<AppState>>,
    Path(name): Path<String>,
    Json(req): Json<StartRequest>,
) -> ApiResult<(StatusCode, Json<ShadowRun>)> {
    if state.store.get_agent(&name).await.is_none() {
        return Err(ApiError::not_found("agent not found"));
    }
    let candidate = state
        .store
        .get_agent_version(&name, &req.version)
        .await
        .map_err(|_| ApiError::not_found("that version of the agent does not exist"))?;
    if state
        .store
        .shadow
        .list(Some(&name))
        .await
        .iter()
        .any(|r| r.status == ShadowStatus::Running)
    {
        return Err(ApiError::too_many(
            "a shadow run of this agent is already going",
        ));
    }
    let limit = req.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let picks = pick_baselines(
        &state.store.list_sessions().await,
        &name,
        &candidate.version,
        limit,
    );
    if picks.is_empty() {
        return Err(ApiError::conflict(
            "no finished runs on other versions of this agent to replay yet",
        ));
    }
    let run = ShadowRun {
        id: Uuid::new_v4(),
        agent: name,
        candidate_version: candidate.version.clone(),
        status: ShadowStatus::Running,
        started_at: Utc::now(),
        finished_at: None,
        total: picks.len(),
        items: vec![],
    };
    state
        .store
        .shadow
        .save(run.clone())
        .await
        .map_err(ApiError::internal)?;
    tokio::spawn(run_shadow(state.clone(), run.clone(), candidate, picks));
    Ok((StatusCode::ACCEPTED, Json(run)))
}

#[derive(Deserialize)]
pub(crate) struct ListQuery {
    agent: Option<String>,
}

pub(crate) async fn list_shadow(
    State(state): State<Arc<AppState>>,
    Query(q): Query<ListQuery>,
) -> Json<Value> {
    Json(json!({ "items": state.store.shadow.list(q.agent.as_deref()).await }))
}

pub(crate) async fn get_shadow(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<ShadowRun>> {
    state
        .store
        .shadow
        .get(id)
        .await
        .map(Json)
        .ok_or_else(|| ApiError::not_found("shadow run not found"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn out(status: SessionStatus, text: &str, cost: f64) -> Outcome {
        Outcome {
            status,
            text: text.into(),
            cost,
        }
    }

    #[test]
    fn similarity_is_word_overlap() {
        assert_eq!(similarity("Total is 42", "total IS 42!"), 1.0);
        assert_eq!(similarity("", ""), 1.0);
        assert_eq!(similarity("alpha beta", "gamma delta"), 0.0);
        assert!((similarity("a b c d", "a b c e") - 0.6).abs() < 1e-9);
    }

    #[test]
    fn verdicts_follow_who_finished_and_how_close_the_answers_are() {
        use SessionStatus::{Completed as C, Failed as F};
        assert_eq!(
            compare(&out(C, "x y", 1.0), &out(F, "", 0.1)).verdict,
            Verdict::Regressed
        );
        assert_eq!(
            compare(&out(F, "", 1.0), &out(C, "x", 1.0)).verdict,
            Verdict::Improved
        );
        assert_eq!(
            compare(&out(F, "", 1.0), &out(F, "", 1.0)).verdict,
            Verdict::Unchanged
        );
        let same = compare(
            &out(C, "the total is 42", 0.10),
            &out(C, "The total is 42.", 0.15),
        );
        assert_eq!(same.verdict, Verdict::Same);
        assert!((same.cost_ratio.unwrap() - 1.5).abs() < 1e-9);
        let changed = compare(&out(C, "the total is 42", 0.0), &out(C, "no idea", 0.2));
        assert_eq!(changed.verdict, Verdict::Changed);
        assert_eq!(changed.cost_ratio, None);
    }

    fn session(
        agent: &str,
        version: &str,
        status: SessionStatus,
        age_h: i64,
        shadow: bool,
    ) -> crate::model::SessionRecord {
        let at = Utc::now() - chrono::Duration::hours(age_h);
        let mut s: crate::model::SessionRecord = serde_json::from_value(json!({
            "id": Uuid::new_v4(), "agent": agent, "agent_version": version,
            "sandbox_id": Uuid::new_v4(), "status": "completed", "input": {"q": age_h},
            "created_at": at, "updated_at": at,
            "last_event_seq": 0, "guest_event_cursor": 0, "capability_token": "x"
        }))
        .unwrap();
        s.status = status;
        s.shadow = shadow;
        s
    }

    #[test]
    fn baselines_are_recent_finished_runs_of_other_versions_without_shadows() {
        use SessionStatus::{Completed, Creating, Failed};
        let sessions = vec![
            session("a", "old", Completed, 5, false),
            session("a", "old", Failed, 1, false),
            session("a", "new", Completed, 2, false),
            session("a", "old", Creating, 0, false),
            session("a", "old", Completed, 3, true),
            session("b", "old", Completed, 4, false),
        ];
        let picks = pick_baselines(&sessions, "a", "new", 10);
        assert_eq!(picks.len(), 2);
        assert_eq!(picks[0].status, Failed);
        assert_eq!(pick_baselines(&sessions, "a", "new", 1).len(), 1);
    }

    #[tokio::test]
    async fn runs_are_stored_listed_and_a_running_one_is_closed_by_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let store = ShadowStore::open(dir.path()).await.unwrap();
        let run = ShadowRun {
            id: Uuid::new_v4(),
            agent: "a".into(),
            candidate_version: "v2".into(),
            status: ShadowStatus::Running,
            started_at: Utc::now(),
            finished_at: None,
            total: 3,
            items: vec![],
        };
        store.save(run.clone()).await.unwrap();
        assert_eq!(store.list(Some("a")).await.len(), 1);
        assert!(store.list(Some("b")).await.is_empty());
        let reopened = ShadowStore::open(dir.path()).await.unwrap();
        let got = reopened.get(run.id).await.unwrap();
        assert_eq!(got.status, ShadowStatus::Done);
        assert!(got.finished_at.is_some());
    }
}
