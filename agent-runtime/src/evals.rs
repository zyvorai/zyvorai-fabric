// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Evals: a named set of cases an agent is run against, scored by plain checks.
//!
//! Each case starts a normal session (so egress, credentials and budgets stay
//! on the agent), waits for it to finish, then applies the case's checks to the
//! session's status, final result and cost. Checks are deterministic on purpose:
//! the same run scores the same way twice, so a drop between two agent versions
//! is a real change and not grader noise.

use crate::{
    app::{self, ApiError},
    model::{CreateSessionRequest, SessionEvent, SessionStatus},
    AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{DateTime, Utc};
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};
use uuid::Uuid;

pub const MAX_CASES: usize = 50;
pub const MAX_CHECKS: usize = 10;
const MAX_TEXT: usize = 2000;
const CASE_TIMEOUT: Duration = Duration::from_secs(600);
const POLL: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Check {
    /// The session reached `completed`.
    Completed,
    /// The final result, as text, contains `text`.
    Contains { text: String },
    /// The final result, as text, does not contain `text`.
    NotContains { text: String },
    /// The final result, as text, matches the regular expression.
    Matches { pattern: String },
    /// A JSON pointer into the final result equals `value`.
    JsonEquals { pointer: String, value: Value },
    /// The run cost no more than `usd`.
    MaxCost { usd: f64 },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalCase {
    pub name: String,
    #[serde(default)]
    pub input: Value,
    pub checks: Vec<Check>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalSet {
    pub id: Uuid,
    pub name: String,
    pub agent: String,
    pub cases: Vec<EvalCase>,
    pub created_at: DateTime<Utc>,
    /// Run again about every 24 hours against the live version (see [`nightly_loop`]).
    #[serde(default)]
    pub nightly: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CheckResult {
    pub check: Check,
    pub passed: bool,
    /// Why it failed, in words. Absent when it passed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaseResult {
    pub name: String,
    pub passed: bool,
    #[serde(default)]
    pub session_id: Option<Uuid>,
    #[serde(default)]
    pub cost: f64,
    #[serde(default)]
    pub checks: Vec<CheckResult>,
    /// Set when the case could not run or timed out, instead of check results.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RunStatus {
    Running,
    Done,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EvalRun {
    pub id: Uuid,
    pub eval_id: Uuid,
    pub agent: String,
    /// The agent version that was deployed when the run started.
    pub agent_version: String,
    pub status: RunStatus,
    pub started_at: DateTime<Utc>,
    #[serde(default)]
    pub finished_at: Option<DateTime<Utc>>,
    pub total: usize,
    pub results: Vec<CaseResult>,
}

impl EvalRun {
    pub fn passed(&self) -> usize {
        self.results.iter().filter(|r| r.passed).count()
    }
}

/// Pass rate (0..=100) of the most recent finished run of `version`, or `None` when it never ran.
pub fn latest_pass_rate(runs: &[EvalRun], agent: &str, version: &str) -> Option<f64> {
    runs.iter()
        .filter(|r| {
            r.agent == agent
                && r.agent_version == version
                && matches!(r.status, RunStatus::Done)
                && r.total > 0
        })
        .max_by_key(|r| r.started_at)
        .map(|r| r.passed() as f64 * 100.0 / r.total as f64)
}

/// Server-side promote gate: a version may go live only if it has an eval result and that result is
/// no more than `max_drop` points below the live version's (when the live one has a result).
pub fn promote_gate(
    runs: &[EvalRun],
    agent: &str,
    live: &str,
    target: &str,
    max_drop: f64,
) -> Result<(), String> {
    let Some(new) = latest_pass_rate(runs, agent, target) else {
        return Err(format!("version {target} has no finished eval run"));
    };
    if let Some(old) = latest_pass_rate(runs, agent, live) {
        if old - new > max_drop {
            return Err(format!(
                "eval pass rate drops from {old:.0}% to {new:.0}% (limit {max_drop:.0} points)"
            ));
        }
    }
    Ok(())
}

/// Text a check reads from a result: strings as they are, anything else as compact JSON.
pub fn text_of(result: &Value) -> String {
    match result {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

fn limited_regex(pattern: &str) -> Result<regex::Regex, String> {
    RegexBuilder::new(pattern)
        .size_limit(1 << 20)
        .build()
        .map_err(|e| format!("invalid pattern: {e}"))
}

/// Refuse a set before it is stored: sizes, empty checks, bad patterns, bad numbers.
pub fn validate(name: &str, cases: &[EvalCase]) -> Result<(), String> {
    if name.trim().is_empty() || name.len() > 120 {
        return Err("name must be 1 to 120 characters".into());
    }
    if cases.is_empty() || cases.len() > MAX_CASES {
        return Err(format!("an eval needs 1 to {MAX_CASES} cases"));
    }
    for case in cases {
        if case.name.trim().is_empty() {
            return Err("every case needs a name".into());
        }
        if case.checks.is_empty() || case.checks.len() > MAX_CHECKS {
            return Err(format!(
                "case '{}' needs 1 to {MAX_CHECKS} checks",
                case.name
            ));
        }
        for check in &case.checks {
            match check {
                Check::Contains { text } | Check::NotContains { text } => {
                    if text.is_empty() || text.len() > MAX_TEXT {
                        return Err("check text must be 1 to 2000 characters".into());
                    }
                }
                Check::Matches { pattern } => {
                    if pattern.len() > MAX_TEXT {
                        return Err("pattern is too long".into());
                    }
                    limited_regex(pattern)?;
                }
                Check::JsonEquals { pointer, .. } => {
                    if !pointer.is_empty() && !pointer.starts_with('/') {
                        return Err("a JSON pointer must be empty or start with '/'".into());
                    }
                }
                Check::MaxCost { usd } => {
                    if !usd.is_finite() || *usd < 0.0 {
                        return Err("max cost must be zero or more".into());
                    }
                }
                Check::Completed => {}
            }
        }
    }
    Ok(())
}

/// What a finished session left behind.
pub struct Outcome<'a> {
    pub status: SessionStatus,
    pub result: &'a Value,
    pub cost: f64,
}

pub fn score_check(check: &Check, o: &Outcome) -> CheckResult {
    let text = text_of(o.result);
    let (passed, detail) = match check {
        Check::Completed => (
            o.status == SessionStatus::Completed,
            format!("session ended as {:?}", o.status).to_lowercase(),
        ),
        Check::Contains { text: needle } => (
            text.contains(needle.as_str()),
            "the result does not contain it".into(),
        ),
        Check::NotContains { text: needle } => (
            !text.contains(needle.as_str()),
            "the result contains it".into(),
        ),
        Check::Matches { pattern } => match limited_regex(pattern) {
            Ok(re) => (re.is_match(&text), "the result does not match".into()),
            Err(e) => (false, e),
        },
        Check::JsonEquals { pointer, value } => match o.result.pointer(pointer) {
            Some(found) => (found == value, format!("found {found}")),
            None => (false, "nothing at that path".into()),
        },
        Check::MaxCost { usd } => (o.cost <= *usd, format!("cost was {:.4}", o.cost)),
    };
    CheckResult {
        check: check.clone(),
        passed,
        detail: (!passed).then_some(detail),
    }
}

/// A case passes when every check does.
pub fn score_case(case: &EvalCase, session_id: Uuid, o: &Outcome) -> CaseResult {
    let checks: Vec<CheckResult> = case.checks.iter().map(|c| score_check(c, o)).collect();
    CaseResult {
        name: case.name.clone(),
        passed: checks.iter().all(|c| c.passed),
        session_id: Some(session_id),
        cost: o.cost,
        checks,
        error: None,
    }
}

fn failed_case(name: &str, session_id: Option<Uuid>, error: impl Into<String>) -> CaseResult {
    CaseResult {
        name: name.into(),
        passed: false,
        session_id,
        cost: 0.0,
        checks: vec![],
        error: Some(error.into()),
    }
}

/// The last `session.result` event's data, and the cost it reports.
pub fn final_result(events: &[SessionEvent]) -> (Value, f64) {
    events
        .iter()
        .rev()
        .find(|e| e.kind == "session.result")
        .map(|e| {
            (
                e.data.clone(),
                e.data.get("cost").and_then(Value::as_f64).unwrap_or(0.0),
            )
        })
        .unwrap_or((Value::Null, 0.0))
}

async fn run_case(
    state: &Arc<AppState>,
    set: &EvalSet,
    case: &EvalCase,
    run_id: Uuid,
) -> CaseResult {
    let req = CreateSessionRequest {
        agent: set.agent.clone(),
        input: case.input.clone(),
        ttl_seconds: None,
        request_id: Some(format!("eval-{run_id}-{}", case.name)),
        start_policy: Default::default(),
        parent_session_id: None,
        user_id: None,
    };
    let id = match app::create_session(State(state.clone()), Json(req)).await {
        Ok((_, Json(view))) => view.id,
        Err(e) => return failed_case(&case.name, None, e.message().to_string()),
    };
    let deadline = tokio::time::Instant::now() + CASE_TIMEOUT;
    loop {
        let Some(session) = state.store.get_session(id).await else {
            return failed_case(&case.name, Some(id), "the session disappeared");
        };
        if session.status.is_terminal() {
            let events = state.store.events_after(id, 0).await.unwrap_or_default();
            let (result, cost) = final_result(&events);
            return score_case(
                case,
                id,
                &Outcome {
                    status: session.status,
                    result: &result,
                    cost,
                },
            );
        }
        if tokio::time::Instant::now() >= deadline {
            return failed_case(&case.name, Some(id), "timed out after 10 minutes");
        }
        tokio::time::sleep(POLL).await;
    }
}

async fn run_eval(state: Arc<AppState>, set: EvalSet, mut run: EvalRun) {
    for case in &set.cases {
        let result = run_case(&state, &set, case, run.id).await;
        run.results.push(result);
        let _ = state.store.save_eval_run(run.clone()).await;
    }
    run.status = RunStatus::Done;
    run.finished_at = Some(Utc::now());
    let _ = state.store.save_eval_run(run).await;
}

/// Runs left `running` by a restart can never finish: close them as interrupted.
pub async fn close_interrupted(state: &AppState) {
    for mut run in state.store.list_eval_runs(None).await {
        if run.status == RunStatus::Running {
            let done: Vec<String> = run.results.iter().map(|r| r.name.clone()).collect();
            if let Some(set) = state.store.get_eval(run.eval_id).await {
                for case in set.cases.iter().filter(|c| !done.contains(&c.name)) {
                    run.results
                        .push(failed_case(&case.name, None, "interrupted by a restart"));
                }
            }
            run.status = RunStatus::Done;
            run.finished_at = Some(Utc::now());
            let _ = state.store.save_eval_run(run).await;
        }
    }
}

#[derive(Deserialize)]
pub(crate) struct CreateEvalRequest {
    name: String,
    agent: String,
    cases: Vec<EvalCase>,
}

pub(crate) async fn list_evals(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(json!({"items": state.store.list_evals().await}))
}

pub(crate) async fn create_eval(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateEvalRequest>,
) -> Result<(StatusCode, Json<EvalSet>), ApiError> {
    if state.store.get_agent(&req.agent).await.is_none() {
        return Err(ApiError::not_found("agent not found"));
    }
    validate(&req.name, &req.cases).map_err(ApiError::bad_request)?;
    let set = EvalSet {
        id: Uuid::new_v4(),
        name: req.name.trim().to_string(),
        agent: req.agent,
        cases: req.cases,
        created_at: Utc::now(),
        nightly: false,
    };
    state
        .store
        .save_eval(set.clone())
        .await
        .map_err(ApiError::internal)?;
    Ok((StatusCode::CREATED, Json(set)))
}

pub(crate) async fn delete_eval(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    if !state
        .store
        .delete_eval(id)
        .await
        .map_err(ApiError::internal)?
    {
        return Err(ApiError::not_found("eval not found"));
    }
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn start_eval_run(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
) -> Result<(StatusCode, Json<EvalRun>), ApiError> {
    begin_run(&state, id)
        .await
        .map(|run| (StatusCode::ACCEPTED, Json(run)))
}

/// Starts a run of the set against the agent's live version and returns at once; the cases run in the background.
async fn begin_run(state: &Arc<AppState>, id: Uuid) -> Result<EvalRun, ApiError> {
    let Some(set) = state.store.get_eval(id).await else {
        return Err(ApiError::not_found("eval not found"));
    };
    let Some(agent) = state.store.get_agent(&set.agent).await else {
        return Err(ApiError::not_found(
            "the agent this eval targets is not deployed",
        ));
    };
    if state
        .store
        .list_eval_runs(Some(id))
        .await
        .iter()
        .any(|r| r.status == RunStatus::Running)
    {
        return Err(ApiError::too_many("this eval is already running"));
    }
    let run = EvalRun {
        id: Uuid::new_v4(),
        eval_id: id,
        agent: set.agent.clone(),
        agent_version: agent.version.clone(),
        status: RunStatus::Running,
        started_at: Utc::now(),
        finished_at: None,
        total: set.cases.len(),
        results: vec![],
    };
    state
        .store
        .save_eval_run(run.clone())
        .await
        .map_err(ApiError::internal)?;
    tokio::spawn(run_eval(state.clone(), set, run.clone()));
    Ok(run)
}

const NIGHTLY_EVERY: chrono::Duration = chrono::Duration::hours(24);

/// Sets marked `nightly` that are due: never run, or last started at least a day ago.
pub fn due_nightly(sets: &[EvalSet], runs: &[EvalRun], now: DateTime<Utc>) -> Vec<Uuid> {
    sets.iter()
        .filter(|s| s.nightly)
        .filter(|s| {
            runs.iter()
                .filter(|r| r.eval_id == s.id)
                .map(|r| r.started_at)
                .max()
                .is_none_or(|last| now - last >= NIGHTLY_EVERY)
        })
        .map(|s| s.id)
        .collect()
}

/// Every ten minutes, starts the nightly sets that are due. A paused or halted agent is skipped, not failed.
pub async fn nightly_loop(state: Arc<AppState>) {
    let mut tick = tokio::time::interval(Duration::from_secs(600));
    loop {
        tick.tick().await;
        let sets = state.store.list_evals().await;
        let runs = state.store.list_eval_runs(None).await;
        for id in due_nightly(&sets, &runs, Utc::now()) {
            let Some(set) = sets.iter().find(|s| s.id == id) else {
                continue;
            };
            if state.store.halt.blocked(&set.agent).await.is_some() {
                continue;
            }
            if let Err(error) = begin_run(&state, id).await {
                tracing::warn!(eval = %id, error = error.message(), "nightly eval did not start");
            }
        }
    }
}

#[derive(Deserialize)]
pub(crate) struct PatchEvalRequest {
    nightly: bool,
}

pub(crate) async fn patch_eval(
    State(state): State<Arc<AppState>>,
    Path(id): Path<Uuid>,
    Json(req): Json<PatchEvalRequest>,
) -> Result<Json<EvalSet>, ApiError> {
    let Some(mut set) = state.store.get_eval(id).await else {
        return Err(ApiError::not_found("eval not found"));
    };
    set.nightly = req.nightly;
    state
        .store
        .save_eval(set.clone())
        .await
        .map_err(ApiError::internal)?;
    Ok(Json(set))
}

#[derive(Deserialize)]
pub(crate) struct RunsQuery {
    eval_id: Option<Uuid>,
}

pub(crate) async fn list_eval_runs(
    State(state): State<Arc<AppState>>,
    Query(q): Query<RunsQuery>,
) -> Json<Value> {
    Json(json!({"items": state.store.list_eval_runs(q.eval_id).await}))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(nightly: bool) -> EvalSet {
        EvalSet {
            id: Uuid::new_v4(),
            name: "s".into(),
            agent: "a".into(),
            cases: vec![],
            created_at: Utc::now(),
            nightly,
        }
    }

    fn run_of(set: &EvalSet, started_at: DateTime<Utc>) -> EvalRun {
        EvalRun {
            id: Uuid::new_v4(),
            eval_id: set.id,
            agent: set.agent.clone(),
            agent_version: "v1".into(),
            status: RunStatus::Done,
            started_at,
            finished_at: None,
            total: 0,
            results: vec![],
        }
    }

    #[test]
    fn nightly_sets_are_due_when_never_run_or_a_day_old() {
        let now = Utc::now();
        let (never, fresh, stale, off) = (set(true), set(true), set(true), set(false));
        let runs = vec![
            run_of(&fresh, now - chrono::Duration::hours(3)),
            run_of(&stale, now - chrono::Duration::hours(25)),
            run_of(&stale, now - chrono::Duration::hours(49)),
        ];
        let sets = vec![never.clone(), fresh, stale.clone(), off];
        assert_eq!(due_nightly(&sets, &runs, now), vec![never.id, stale.id]);
    }

    fn outcome<'a>(status: SessionStatus, result: &'a Value, cost: f64) -> Outcome<'a> {
        Outcome {
            status,
            result,
            cost,
        }
    }

    #[test]
    fn text_checks_read_strings_and_json_alike() {
        let r = json!({"answer": "42 items", "ok": true});
        let o = outcome(SessionStatus::Completed, &r, 0.0);
        assert!(
            score_check(
                &Check::Contains {
                    text: "42 items".into()
                },
                &o
            )
            .passed
        );
        assert!(!score_check(&Check::NotContains { text: "42".into() }, &o).passed);
        assert!(
            score_check(
                &Check::Matches {
                    pattern: r"\d+ items".into()
                },
                &o
            )
            .passed
        );
        let s = json!("plain answer");
        assert!(
            score_check(
                &Check::Contains {
                    text: "plain".into()
                },
                &outcome(SessionStatus::Completed, &s, 0.0)
            )
            .passed
        );
    }

    #[test]
    fn json_equals_and_cost_and_status() {
        let r = json!({"answer": {"total": 7}});
        let o = outcome(SessionStatus::Failed, &r, 0.5);
        let eq = |p: &str, v: Value| Check::JsonEquals {
            pointer: p.into(),
            value: v,
        };
        assert!(score_check(&eq("/answer/total", json!(7)), &o).passed);
        let missing = score_check(&eq("/answer/nope", json!(7)), &o);
        assert!(!missing.passed);
        assert_eq!(missing.detail.as_deref(), Some("nothing at that path"));
        assert!(!score_check(&Check::MaxCost { usd: 0.25 }, &o).passed);
        assert!(score_check(&Check::MaxCost { usd: 0.5 }, &o).passed);
        let done = score_check(&Check::Completed, &o);
        assert!(!done.passed);
        assert_eq!(done.detail.as_deref(), Some("session ended as failed"));
    }

    #[test]
    fn a_case_passes_only_when_every_check_does() {
        let case = EvalCase {
            name: "c".into(),
            input: json!({}),
            checks: vec![Check::Completed, Check::Contains { text: "yes".into() }],
        };
        let r = json!("no");
        let result = score_case(
            &case,
            Uuid::nil(),
            &outcome(SessionStatus::Completed, &r, 0.0),
        );
        assert!(!result.passed);
        assert_eq!(result.checks.iter().filter(|c| c.passed).count(), 1);
    }

    #[test]
    fn a_bad_regex_fails_the_check_rather_than_panicking() {
        let r = json!("x");
        let c = score_check(
            &Check::Matches {
                pattern: "(".into(),
            },
            &outcome(SessionStatus::Completed, &r, 0.0),
        );
        assert!(!c.passed);
    }

    fn case(checks: Vec<Check>) -> EvalCase {
        EvalCase {
            name: "c".into(),
            input: json!({}),
            checks,
        }
    }

    #[test]
    fn validation_refuses_bad_sets() {
        assert!(validate("", &[case(vec![Check::Completed])]).is_err());
        assert!(validate("n", &[]).is_err());
        assert!(validate("n", &[case(vec![])]).is_err());
        assert!(validate(
            "n",
            &[case(vec![Check::Contains {
                text: String::new()
            }])]
        )
        .is_err());
        assert!(validate(
            "n",
            &[case(vec![Check::Matches {
                pattern: "(".into()
            }])]
        )
        .is_err());
        assert!(validate(
            "n",
            &[case(vec![Check::JsonEquals {
                pointer: "a/b".into(),
                value: json!(1)
            }])]
        )
        .is_err());
        assert!(validate("n", &[case(vec![Check::MaxCost { usd: -1.0 }])]).is_err());
        assert!(validate("n", &[case(vec![Check::MaxCost { usd: f64::NAN }])]).is_err());
        let many: Vec<EvalCase> = (0..MAX_CASES + 1)
            .map(|_| case(vec![Check::Completed]))
            .collect();
        assert!(validate("n", &many).is_err());
        assert!(validate(
            "n",
            &[case(vec![
                Check::Completed,
                Check::JsonEquals {
                    pointer: String::new(),
                    value: json!(1)
                }
            ])]
        )
        .is_ok());
    }

    #[test]
    fn the_final_result_is_the_last_result_event() {
        let ev = |kind: &str, data: Value| SessionEvent {
            session_id: Uuid::nil(),
            seq: 0,
            kind: kind.into(),
            data,
            timestamp: Utc::now(),
        };
        let (r, cost) = final_result(&[
            ev("session.result", json!({"a": 1, "cost": 0.1})),
            ev("session.log", json!("x")),
            ev("session.result", json!({"a": 2, "cost": 0.3})),
        ]);
        assert_eq!(r["a"], 2);
        assert!((cost - 0.3).abs() < 1e-9);
        assert_eq!(final_result(&[]).0, Value::Null);
    }

    #[test]
    fn checks_round_trip_through_json_as_the_api_documents() {
        let c: Check = serde_json::from_value(json!({"kind": "max_cost", "usd": 0.2})).unwrap();
        assert_eq!(c, Check::MaxCost { usd: 0.2 });
        assert!(serde_json::from_value::<Check>(json!({"kind": "nope"})).is_err());
    }
}

#[cfg(test)]
mod gate_tests {
    use super::*;

    fn run(version: &str, passed: usize, total: usize) -> EvalRun {
        EvalRun {
            id: Uuid::new_v4(),
            eval_id: Uuid::new_v4(),
            agent: "a".into(),
            agent_version: version.into(),
            status: RunStatus::Done,
            started_at: Utc::now(),
            finished_at: None,
            total,
            results: (0..total)
                .map(|i| CaseResult {
                    name: format!("c{i}"),
                    passed: i < passed,
                    session_id: None,
                    cost: 0.0,
                    checks: vec![],
                    error: None,
                })
                .collect(),
        }
    }

    #[test]
    fn gate_blocks_unevaluated_and_regressing_versions() {
        let runs = vec![run("v1", 9, 10), run("v2", 5, 10), run("v3", 9, 10)];
        assert!(promote_gate(&runs, "a", "v1", "v4", 10.0).is_err());
        assert!(promote_gate(&runs, "a", "v1", "v2", 10.0).is_err());
        assert!(promote_gate(&runs, "a", "v1", "v3", 10.0).is_ok());
    }
}
