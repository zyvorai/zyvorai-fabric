// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Evidence pack: one signed export of what the agents did over a period, for an auditor.
//!
//! It holds counts and identifiers, never prompts, results or request bodies: sessions by status and agent,
//! every approval and how it was decided, every refusal the runtime made, every emergency stop, which agents
//! were deployed and who owns them, and the head of the tamper-evident audit chain. It is signed with the same
//! key as session recordings (`ZYVOR_AGENT_RECORDING_KEY`), so `POST /v1/recordings/verify` checks it too.

use crate::{
    app::{ApiError, ApiResult},
    audit::{AuditEntry, AuditPhase, ChainStatus},
    model::{ApprovalRecord, ApprovalStatus, SessionRecord},
    AppState,
};
use axum::{
    extract::{Query, State},
    Json,
};
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::BTreeMap, sync::Arc};

pub const FORMAT: &str = "sentra.evidence/1";
/// Longest period one pack may cover.
pub const MAX_DAYS: i64 = 366;
/// Refusals listed one by one; the rest are only counted.
const MAX_LISTED_REFUSALS: usize = 1000;

fn rfc(t: DateTime<Utc>) -> String {
    t.to_rfc3339_opts(SecondsFormat::Millis, true)
}

pub struct AgentSummary {
    pub name: String,
    pub version: String,
    pub owner: Option<String>,
}

pub struct Inputs<'a> {
    pub from: DateTime<Utc>,
    pub to: DateTime<Utc>,
    pub generated_at: DateTime<Utc>,
    pub sessions: &'a [SessionRecord],
    pub approvals: &'a [ApprovalRecord],
    pub audit: &'a [AuditEntry],
    pub chain: &'a ChainStatus,
    pub agents: &'a [AgentSummary],
    /// Operator prices (`ZYVOR_AGENT_MODEL_PRICES_FILE`); without them calls are counted but have no cost.
    pub prices: Option<&'a crate::model_gateway::Prices>,
}

fn name_of<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_else(|| "unknown".into())
}

fn bump(map: &mut BTreeMap<String, u64>, key: String) {
    *map.entry(key).or_insert(0) += 1;
}

/// Model calls in `entries`: counts, tokens, and cost where a price and reported tokens allow. Calls on a model with
/// no price, or that reported no tokens, are counted as unpriced, never as free.
fn spend(inp: &Inputs, entries: &[&AuditEntry], agent_of: &BTreeMap<uuid::Uuid, String>) -> Value {
    let calls: Vec<_> = entries
        .iter()
        .filter(|e| e.action == "model.call")
        .collect();
    let ok: Vec<_> = calls
        .iter()
        .filter(|e| e.phase == AuditPhase::Performed)
        .collect();
    let n = |e: &AuditEntry, k: &str| e.detail.get(k).and_then(Value::as_u64).unwrap_or(0);
    let (mut priced, mut total) = (0u64, 0.0f64);
    let mut by_model: BTreeMap<String, (u64, f64)> = BTreeMap::new();
    let mut by_agent: BTreeMap<String, (u64, f64)> = BTreeMap::new();
    for e in &ok {
        let model = e
            .detail
            .get("model")
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .to_string();
        let cost = crate::model_gateway::call_cost(inp.prices, e);
        let agent = e
            .session_id
            .and_then(|id| agent_of.get(&id).cloned())
            .unwrap_or_else(|| "unknown".into());
        for (map, key) in [(&mut by_model, model), (&mut by_agent, agent)] {
            let slot = map.entry(key).or_insert((0, 0.0));
            slot.0 += 1;
            slot.1 += cost.unwrap_or(0.0);
        }
        if let Some(c) = cost {
            priced += 1;
            total += c;
        }
    }
    let table = |m: BTreeMap<String, (u64, f64)>| -> Value {
        m.into_iter()
            .map(|(k, (calls, cost))| (k, json!({ "calls": calls, "cost": cost })))
            .collect::<serde_json::Map<_, _>>()
            .into()
    };
    json!({
        "calls": ok.len(),
        "failed_calls": calls.len() - ok.len(),
        "priced_calls": priced,
        "unpriced_calls": ok.len() as u64 - priced,
        "prompt_tokens": ok.iter().map(|e| n(e, "prompt_tokens")).sum::<u64>(),
        "completion_tokens": ok.iter().map(|e| n(e, "completion_tokens")).sum::<u64>(),
        "cost": inp.prices.map(|_| total),
        "currency": inp.prices.map(|p| p.currency.clone()),
        "by_model": table(by_model),
        "by_agent": table(by_agent),
        "note": "cost covers only calls on a model with a price whose reply reported tokens; the rest are counted as unpriced",
    })
}

pub fn build(inp: &Inputs) -> Value {
    let in_period = |t: DateTime<Utc>| t >= inp.from && t < inp.to;

    let sessions: Vec<_> = inp
        .sessions
        .iter()
        .filter(|s| in_period(s.created_at))
        .collect();
    let (mut by_status, mut by_agent) = (BTreeMap::new(), BTreeMap::new());
    for s in &sessions {
        bump(&mut by_status, name_of(&s.status));
        bump(&mut by_agent, s.agent.clone());
    }
    let tool_calls: u64 = sessions.iter().map(|s| u64::from(s.tool_calls)).sum();

    let mut approvals: Vec<_> = inp
        .approvals
        .iter()
        .filter(|a| in_period(a.created_at))
        .collect();
    approvals.sort_by_key(|a| a.created_at);
    let mut by_decision = BTreeMap::new();
    for a in &approvals {
        bump(&mut by_decision, name_of(&a.status));
    }
    let decided: Vec<Value> = approvals
        .iter()
        .map(|a| {
            json!({
                "id": a.id,
                "session_id": a.session_id,
                "kind": name_of(&a.kind),
                "subject": a.subject,
                "status": name_of(&a.status),
                "created_at": rfc(a.created_at),
                "decided_at": a.decided_at.map(rfc),
                "waited_seconds": a.decided_at.map(|d| (d - a.created_at).num_seconds().max(0)),
            })
        })
        .collect();
    let pending = approvals
        .iter()
        .filter(|a| a.status == ApprovalStatus::Pending)
        .count();

    let entries: Vec<_> = inp.audit.iter().filter(|e| in_period(e.at)).collect();
    let mut by_phase = BTreeMap::new();
    let mut refusal_counts = BTreeMap::new();
    let mut refusals = Vec::new();
    let mut stops = Vec::new();
    for e in &entries {
        bump(&mut by_phase, name_of(&e.phase));
        if e.phase == AuditPhase::Denied {
            bump(&mut refusal_counts, e.action.clone());
            if refusals.len() < MAX_LISTED_REFUSALS {
                refusals.push(json!({
                    "seq": e.seq, "at": rfc(e.at), "action": e.action,
                    "subject": e.subject, "session_id": e.session_id,
                }));
            }
        }
        if e.action.starts_with("halt.") {
            stops.push(json!({
                "seq": e.seq, "at": rfc(e.at), "action": e.action, "subject": e.subject,
            }));
        }
    }
    let refusal_total: u64 = refusal_counts.values().sum();
    let agent_of: BTreeMap<uuid::Uuid, String> = inp
        .sessions
        .iter()
        .map(|s| (s.id, s.agent.clone()))
        .collect();
    let spend = spend(inp, &entries, &agent_of);

    json!({
        "format": FORMAT,
        "period": { "from": rfc(inp.from), "to": rfc(inp.to) },
        "generated_at": rfc(inp.generated_at),
        "audit_chain": {
            "entries_total": inp.chain.entries,
            "verified": inp.chain.chain_ok,
            "broken_at": inp.chain.broken_at,
            "period_entries": entries.len(),
            "first_seq": entries.first().map(|e| e.seq),
            "last_seq": entries.last().map(|e| e.seq),
            "last_hash": entries.last().map(|e| e.hash.clone()),
        },
        "sessions": {
            "total": sessions.len(),
            "by_status": by_status,
            "by_agent": by_agent,
            "brokered_requests": tool_calls,
        },
        "approvals": {
            "total": approvals.len(),
            "by_decision": by_decision,
            "pending": pending,
            "items": decided,
        },
        "audit": { "by_phase": by_phase },
        "spend": spend,
        "refusals": {
            "total": refusal_total,
            "by_action": refusal_counts,
            "listed": refusals.len(),
            "items": refusals,
        },
        "emergency_stops": stops,
        "agents": inp.agents.iter().map(|a| json!({
            "name": a.name, "version": a.version, "owner": a.owner,
        })).collect::<Vec<_>>(),
        "masking": "counts and identifiers only: no prompts, results, request bodies or approval text",
    })
}

#[derive(Debug, Deserialize)]
pub(crate) struct EvidenceQuery {
    from: Option<DateTime<Utc>>,
    to: Option<DateTime<Utc>>,
}

/// The period asked for: `to` defaults to now, `from` to 30 days before `to`; at most a year.
pub(crate) fn period(
    q: &EvidenceQuery,
    now: DateTime<Utc>,
) -> Result<(DateTime<Utc>, DateTime<Utc>), String> {
    let to = q.to.unwrap_or(now);
    let from = q.from.unwrap_or(to - Duration::days(30));
    if from >= to {
        return Err("from must be before to".into());
    }
    if to - from > Duration::days(MAX_DAYS) {
        return Err(format!("a pack covers at most {MAX_DAYS} days"));
    }
    Ok((from, to))
}

/// `GET /v1/evidence?from=&to=`: the signed pack for the period. Off (404) unless a recording key is set.
pub(crate) async fn get_evidence(
    State(state): State<Arc<AppState>>,
    Query(q): Query<EvidenceQuery>,
) -> ApiResult<Json<Value>> {
    let Some(seed) = state.config.recording_key else {
        return Err(ApiError::not_found(
            "evidence packs are not enabled: set ZYVOR_AGENT_RECORDING_KEY",
        ));
    };
    let now = Utc::now();
    let (from, to) = period(&q, now).map_err(ApiError::bad_request)?;
    let sessions = state.store.list_sessions().await;
    let approvals = state.store.list_approvals().await;
    let audit = state
        .store
        .audit
        .list(None, usize::MAX)
        .await
        .map_err(ApiError::internal)?;
    let chain = state
        .store
        .audit
        .verify()
        .await
        .map_err(ApiError::internal)?;
    let agents: Vec<_> = state
        .store
        .list_agents()
        .await
        .into_iter()
        .map(|a| AgentSummary {
            name: a.name,
            version: a.version,
            owner: a.manifest.owner,
        })
        .collect();
    let prices = crate::model_gateway::Prices::load(state.config.model_prices_file.as_deref())
        .ok()
        .flatten();
    let bundle = build(&Inputs {
        from,
        to,
        generated_at: now,
        sessions: &sessions,
        approvals: &approvals,
        audit: &audit,
        chain: &chain,
        agents: &agents,
        prices: prices.as_ref(),
    });
    let _ = state
        .store
        .audit
        .append(
            None,
            AuditPhase::Performed,
            "evidence.export",
            None,
            json!({ "from": rfc(from), "to": rfc(to) }),
        )
        .await;
    Ok(Json(crate::recording::sign(bundle, &seed)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::SessionStatus;
    use uuid::Uuid;

    fn t(h: i64) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339("2026-03-01T00:00:00Z")
            .unwrap()
            .with_timezone(&Utc)
            + Duration::hours(h)
    }

    fn session(agent: &str, status: SessionStatus, at: DateTime<Utc>, calls: u32) -> SessionRecord {
        let mut s: SessionRecord = serde_json::from_value(json!({
            "id": Uuid::new_v4(), "agent": agent, "agent_version": "v1",
            "sandbox_id": Uuid::new_v4(), "status": "completed", "input": {},
            "created_at": at, "updated_at": at,
            "last_event_seq": 0, "guest_event_cursor": 0, "capability_token": "secret-token"
        }))
        .unwrap();
        s.status = status;
        s.tool_calls = calls;
        s
    }

    fn entry(seq: u64, at: DateTime<Utc>, phase: AuditPhase, action: &str) -> AuditEntry {
        AuditEntry {
            seq,
            at,
            session_id: None,
            phase,
            action: action.into(),
            subject: Some("host.example".into()),
            detail: json!({"body": "must never be copied"}),
            prev_hash: String::new(),
            hash: format!("h{seq}"),
        }
    }

    fn priced_pack(sessions: &[SessionRecord], audit: &[AuditEntry], with_prices: bool) -> Value {
        let f = std::env::temp_dir().join(format!("zyvor-ev-prices-{}.json", Uuid::new_v4()));
        std::fs::write(
            &f,
            json!({"currency": "USD", "prices": {"m1": {"input_per_mtok": 1.0, "output_per_mtok": 2.0}}})
                .to_string(),
        )
        .unwrap();
        let prices = crate::model_gateway::Prices::load(Some(&f))
            .unwrap()
            .unwrap();
        let chain = ChainStatus {
            entries: audit.len() as u64,
            chain_ok: true,
            broken_at: None,
        };
        build(&Inputs {
            from: t(0),
            to: t(24),
            generated_at: t(25),
            sessions,
            approvals: &[],
            audit,
            chain: &chain,
            agents: &[],
            prices: with_prices.then_some(&prices),
        })
    }

    fn model_call(
        seq: u64,
        session: Uuid,
        model: &str,
        tokens: Option<(u64, u64)>,
        phase: AuditPhase,
    ) -> AuditEntry {
        let mut e = entry(seq, t(2), phase, "model.call");
        e.session_id = Some(session);
        e.detail = match tokens {
            Some((p, c)) => json!({"model": model, "prompt_tokens": p, "completion_tokens": c}),
            None => json!({"model": model}),
        };
        e
    }

    #[test]
    fn spend_counts_priced_calls_and_never_treats_the_rest_as_free() {
        let s = session("billing", SessionStatus::Completed, t(1), 0);
        let audit = vec![
            model_call(
                1,
                s.id,
                "m1",
                Some((1_000_000, 500_000)),
                AuditPhase::Performed,
            ), // 1.0 + 1.0
            model_call(2, s.id, "m1", Some((1_000_000, 0)), AuditPhase::Performed), // 1.0
            model_call(3, s.id, "other", Some((10, 10)), AuditPhase::Performed),    // no price
            model_call(4, s.id, "m1", None, AuditPhase::Performed),                 // no tokens
            model_call(5, s.id, "m1", Some((5, 5)), AuditPhase::Failed),            // failed
        ];
        let v = priced_pack(&[s], &audit, true);
        let sp = &v["spend"];
        assert_eq!(sp["calls"], 4);
        assert_eq!(sp["failed_calls"], 1);
        assert_eq!(sp["priced_calls"], 2);
        assert_eq!(sp["unpriced_calls"], 2);
        assert!((sp["cost"].as_f64().unwrap() - 3.0).abs() < 1e-9);
        assert_eq!(sp["currency"], "USD");
        assert_eq!(sp["by_model"]["m1"]["calls"], 3);
        assert_eq!(sp["by_agent"]["billing"]["calls"], 4);
        assert_eq!(sp["prompt_tokens"], 2_000_010);
    }

    #[test]
    fn without_a_price_file_spend_has_calls_but_no_cost() {
        let s = session("billing", SessionStatus::Completed, t(1), 0);
        let audit = vec![model_call(
            1,
            s.id,
            "m1",
            Some((100, 100)),
            AuditPhase::Performed,
        )];
        let v = priced_pack(&[s], &audit, false);
        assert_eq!(v["spend"]["calls"], 1);
        assert_eq!(v["spend"]["unpriced_calls"], 1);
        assert!(v["spend"]["cost"].is_null());
    }

    fn pack(sessions: &[SessionRecord], audit: &[AuditEntry]) -> Value {
        let chain = ChainStatus {
            entries: audit.len() as u64,
            chain_ok: true,
            broken_at: None,
        };
        build(&Inputs {
            from: t(0),
            to: t(24),
            generated_at: t(25),
            sessions,
            approvals: &[],
            audit,
            chain: &chain,
            agents: &[AgentSummary {
                name: "billing".into(),
                version: "v1".into(),
                owner: Some("finance".into()),
            }],
            prices: None,
        })
    }

    #[test]
    fn only_the_period_is_counted_and_nothing_secret_is_copied() {
        let sessions = [
            session("billing", SessionStatus::Completed, t(1), 3),
            session("billing", SessionStatus::Failed, t(2), 4),
            session("other", SessionStatus::Completed, t(30), 99),
        ];
        let audit = [
            entry(0, t(1), AuditPhase::Performed, "egress.request"),
            entry(1, t(2), AuditPhase::Denied, "egress.tool_budget"),
            entry(2, t(3), AuditPhase::Performed, "halt.all"),
            entry(3, t(40), AuditPhase::Denied, "late"),
        ];
        let p = pack(&sessions, &audit);
        assert_eq!(p["sessions"]["total"], 2);
        assert_eq!(p["sessions"]["by_status"]["completed"], 1);
        assert_eq!(p["sessions"]["by_status"]["failed"], 1);
        assert_eq!(p["sessions"]["brokered_requests"], 7);
        assert_eq!(p["refusals"]["total"], 1);
        assert_eq!(p["refusals"]["by_action"]["egress.tool_budget"], 1);
        assert_eq!(p["emergency_stops"].as_array().unwrap().len(), 1);
        assert_eq!(p["audit_chain"]["period_entries"], 3);
        assert_eq!(p["audit_chain"]["last_hash"], "h2");
        assert_eq!(p["agents"][0]["owner"], "finance");
        let text = p.to_string();
        assert!(!text.contains("must never be copied"));
        assert!(!text.contains("secret-token"));
    }

    #[test]
    fn a_broken_chain_is_reported_not_hidden() {
        let chain = ChainStatus {
            entries: 5,
            chain_ok: false,
            broken_at: Some(3),
        };
        let p = build(&Inputs {
            from: t(0),
            to: t(1),
            generated_at: t(2),
            sessions: &[],
            approvals: &[],
            audit: &[],
            chain: &chain,
            agents: &[],
            prices: None,
        });
        assert_eq!(p["audit_chain"]["verified"], false);
        assert_eq!(p["audit_chain"]["broken_at"], 3);
    }

    #[test]
    fn the_period_defaults_to_thirty_days_and_is_capped_at_a_year() {
        let q = |from, to| EvidenceQuery { from, to };
        let (from, to) = period(&q(None, None), t(0)).unwrap();
        assert_eq!(to - from, Duration::days(30));
        assert!(period(&q(Some(t(5)), Some(t(5))), t(9)).is_err());
        assert!(period(&q(Some(t(0) - Duration::days(400)), Some(t(0))), t(9)).is_err());
    }

    #[test]
    fn a_signed_pack_verifies_and_tampering_is_caught() {
        let p = pack(
            &[session("billing", SessionStatus::Completed, t(1), 0)],
            &[],
        );
        let mut signed = crate::recording::sign(p, &[7u8; 32]);
        assert!(crate::recording::verify(&signed).is_ok());
        signed["bundle"]["sessions"]["total"] = json!(0);
        assert!(crate::recording::verify(&signed).is_err());
    }
}
