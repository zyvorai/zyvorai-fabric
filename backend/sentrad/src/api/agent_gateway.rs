// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Gateway for the agent-runtime APIs the console uses beyond sessions: goals, threads, memory,
//! schedules, tool (MCP) servers and usage.
//!
//! fabricd reaches the runtime with its operator token, and the runtime trusts an operator to name any
//! user. So this module is where the per-user rules live:
//! - only the routes listed in [`classify`] are forwarded, each with the lowest role that may call it;
//! - a non-admin's `user_id` is always their own (query and body), whatever the client sent;
//! - a non-admin's agent names are scoped to their tenant, as for sessions;
//! - id-based goal and thread routes check the owner first, because the runtime does not for an operator;
//! - fleet-wide data (model usage, grants, tool servers) is admin only.

use axum::{
    extract::{Path, Query, State},
    http::{Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use security::{Claims, RequireRead, Role};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Arc;

use super::agent_runtime::{
    agent_visible, json_response, proxy, proxy_json, scope_agent_name, session_user_id,
    valid_skill_name,
};
use crate::server::AppState;

/// Lowest role that may call a route.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Access {
    Read,
    Write,
    Admin,
}

/// Whose record an id-based route touches, so ownership is checked before forwarding.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Owned {
    No,
    Goal,
    Thread,
}

/// What to drop from a list response for a non-admin.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Filter {
    None,
    /// Goals of agents outside the caller's tenant.
    GoalAgents,
    /// Schedules that belong to someone else.
    ScheduleUsers,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Rule {
    pub upstream: String,
    pub access: Access,
    /// The record is a person's own: stamp `user_id`.
    pub per_user: bool,
    pub owned: Owned,
    pub filter: Filter,
    /// The body names an agent that must be scoped to the caller's tenant.
    pub scope_agent: bool,
}

fn is_uuid(s: &str) -> bool {
    uuid::Uuid::parse_str(s).is_ok()
}

fn is_grant_key(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn rule(upstream: String, access: Access) -> Rule {
    Rule {
        upstream,
        access,
        per_user: false,
        owned: Owned::No,
        filter: Filter::None,
        scope_agent: false,
    }
}

/// Map a console request (`GET goals/{id}`) to the runtime route it may reach, or `None`.
/// An agent name as the runtime accepts it: ASCII letters, digits, `.`, `_` and `-`, at most 80.
fn is_agent_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 80
        && name != "."
        && name != ".."
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

pub(crate) fn classify(method: &Method, rest: &str) -> Option<Rule> {
    let segs: Vec<&str> = rest.split('/').collect();
    if segs.iter().any(|s| s.is_empty()) {
        return None;
    }
    let m = method.as_str();
    match (segs.as_slice(), m) {
        // Goals
        (["goals"], "GET") => Some(Rule {
            per_user: true,
            filter: Filter::GoalAgents,
            ..rule("/v1/goals".into(), Access::Read)
        }),
        (["goals"], "POST") => Some(Rule {
            per_user: true,
            scope_agent: true,
            ..rule("/v1/goals".into(), Access::Write)
        }),
        (["goals", id], "GET") if is_uuid(id) => Some(Rule {
            per_user: true,
            owned: Owned::Goal,
            ..rule(format!("/v1/goals/{id}"), Access::Read)
        }),
        (["goals", id], "PATCH") if is_uuid(id) => Some(Rule {
            per_user: true,
            owned: Owned::Goal,
            ..rule(format!("/v1/goals/{id}"), Access::Write)
        }),
        (["goals", id, "advance"], "POST") if is_uuid(id) => Some(Rule {
            per_user: true,
            owned: Owned::Goal,
            ..rule(format!("/v1/goals/{id}/advance"), Access::Write)
        }),
        (["goals", id, "plan"], "POST") if is_uuid(id) => Some(Rule {
            per_user: true,
            owned: Owned::Goal,
            ..rule(format!("/v1/goals/{id}/plan"), Access::Write)
        }),
        (["goals", id, "plan", verb @ ("accept" | "reject")], "POST") if is_uuid(id) => {
            Some(Rule {
                per_user: true,
                owned: Owned::Goal,
                ..rule(format!("/v1/goals/{id}/plan/{verb}"), Access::Write)
            })
        }
        // Threads
        (["threads"], "GET") => Some(Rule {
            per_user: true,
            ..rule("/v1/threads".into(), Access::Read)
        }),
        (["threads"], "POST") => Some(Rule {
            per_user: true,
            scope_agent: true,
            ..rule("/v1/threads".into(), Access::Write)
        }),
        (["threads", id], "GET") if is_uuid(id) => Some(Rule {
            per_user: true,
            owned: Owned::Thread,
            ..rule(format!("/v1/threads/{id}"), Access::Read)
        }),
        (["threads", id], "DELETE") if is_uuid(id) => Some(Rule {
            per_user: true,
            owned: Owned::Thread,
            ..rule(format!("/v1/threads/{id}"), Access::Write)
        }),
        (["threads", id, "messages"], "GET") if is_uuid(id) => Some(Rule {
            per_user: true,
            owned: Owned::Thread,
            ..rule(format!("/v1/threads/{id}/messages"), Access::Read)
        }),
        // Memory: the runtime keys it by user, so another person's entry is unreachable once `user_id` is stamped.
        (["memory"], "GET") => Some(Rule {
            per_user: true,
            ..rule("/v1/memory".into(), Access::Read)
        }),
        (["memory"], "POST" | "DELETE") => Some(Rule {
            per_user: true,
            ..rule("/v1/memory".into(), Access::Write)
        }),
        (["memory", "settings"], "PUT") => Some(Rule {
            per_user: true,
            ..rule("/v1/memory/settings".into(), Access::Write)
        }),
        (["memory", id], "PATCH" | "DELETE") if is_uuid(id) => Some(Rule {
            per_user: true,
            ..rule(format!("/v1/memory/{id}"), Access::Write)
        }),
        (["memory", id, verb @ ("accept" | "reject")], "POST") if is_uuid(id) => Some(Rule {
            per_user: true,
            ..rule(format!("/v1/memory/{id}/{verb}"), Access::Write)
        }),
        // Schedules start agents on a clock, so changing them is an admin action (like triggers).
        (["schedules"], "GET") => Some(Rule {
            filter: Filter::ScheduleUsers,
            ..rule("/v1/schedules".into(), Access::Read)
        }),
        (["schedules"], "POST") => Some(rule("/v1/schedules".into(), Access::Admin)),
        (["schedules", id], "DELETE") if is_uuid(id) => {
            Some(rule(format!("/v1/schedules/{id}"), Access::Admin))
        }
        // Tool servers can carry credentials: admin only, reads included.
        (["tool-servers"], "GET") => Some(rule("/v1/mcp/servers".into(), Access::Admin)),
        (["tool-servers", name], "GET") if valid_skill_name(name) => {
            Some(rule(format!("/v1/mcp/servers/{name}"), Access::Admin))
        }
        (["tool-servers", name, "dry-run"], "GET") if valid_skill_name(name) => Some(rule(
            format!("/v1/mcp/servers/{name}/dry-run"),
            Access::Admin,
        )),
        (["tool-servers", name], "PUT" | "DELETE") if valid_skill_name(name) => {
            Some(rule(format!("/v1/mcp/servers/{name}"), Access::Admin))
        }
        // Shadow runs replay past inputs on a stored version: they start real sessions, so admin only.
        (["agents", name, "shadow"], "POST") if is_agent_name(name) => {
            Some(rule(format!("/v1/agents/{name}/shadow"), Access::Admin))
        }
        (["shadow-runs"], "GET") => Some(rule("/v1/shadow-runs".into(), Access::Admin)),
        (["shadow-runs", id], "GET") if is_uuid(id) => {
            Some(rule(format!("/v1/shadow-runs/{id}"), Access::Admin))
        }
        // The signed evidence pack covers every user's activity: admin only.
        (["evidence"], "GET") => Some(rule("/v1/evidence".into(), Access::Admin)),
        // Kill switch: stopping or resuming agents is admin only; anyone signed in can read the state.
        (["halt"], "GET") => Some(rule("/v1/halt".into(), Access::Read)),
        (["halt"], "POST" | "DELETE") => Some(rule("/v1/halt".into(), Access::Admin)),
        (["agents", name, "pause"], "POST" | "DELETE") if is_agent_name(name) => {
            Some(rule(format!("/v1/agents/{name}/pause"), Access::Admin))
        }
        // Evals start real sessions that spend model budget, so every route is admin only.
        (["evals"], "GET" | "POST") => Some(rule("/v1/evals".into(), Access::Admin)),
        (["evals", id], "DELETE") if is_uuid(id) => {
            Some(rule(format!("/v1/evals/{id}"), Access::Admin))
        }
        (["evals", id], "PATCH") if is_uuid(id) => {
            Some(rule(format!("/v1/evals/{id}"), Access::Admin))
        }
        // Every rating of every run, across users: admin only.
        (["feedback"], "GET") => Some(rule("/v1/feedback".into(), Access::Admin)),
        (["evals", id, "run"], "POST") if is_uuid(id) => {
            Some(rule(format!("/v1/evals/{id}/run"), Access::Admin))
        }
        (["eval-runs"], "GET") => Some(rule("/v1/eval-runs".into(), Access::Admin)),
        // Agent versions: anyone signed in can see them; moving the live pointer (a promote or a
        // rollback) changes what every new session runs, so it is admin only.
        (["agents", name, "versions"], "GET") if is_agent_name(name) => {
            Some(rule(format!("/v1/agents/{name}/versions"), Access::Read))
        }
        (["agents", name, "promote"], "POST") if is_agent_name(name) => {
            Some(rule(format!("/v1/agents/{name}/promote"), Access::Admin))
        }
        // Usage: a person's own counts, or any person's for an admin.
        (["usage"], "GET") => Some(Rule {
            per_user: true,
            ..rule("/v1/usage".into(), Access::Read)
        }),
        // Fleet-wide model spend and the grants behind it.
        (["model-usage"], "GET") => Some(rule("/v1/model-usage".into(), Access::Admin)),
        (["model-grants"], "GET") => Some(rule("/v1/model-grants".into(), Access::Admin)),
        (["model-grants", key], "DELETE") if is_grant_key(key) => {
            Some(rule(format!("/v1/model-grants/{key}"), Access::Admin))
        }
        _ => None,
    }
}

/// Query to send upstream: a non-admin always names themselves; an admin may name someone else.
pub(crate) fn upstream_query(
    claims: &Claims,
    rule: &Rule,
    mut query: HashMap<String, String>,
) -> HashMap<String, String> {
    if rule.per_user {
        if claims.role != Role::Admin || !query.contains_key("user_id") {
            query.insert("user_id".into(), session_user_id(claims));
        }
    } else {
        query.remove("user_id");
    }
    query
}

/// Body to send upstream, with the owner stamped and the agent scoped to the caller's tenant.
pub(crate) fn upstream_body(claims: &Claims, rule: &Rule, body: Option<Value>) -> Option<Value> {
    let mut body = body?;
    if let Some(obj) = body.as_object_mut() {
        if rule.per_user && claims.role != Role::Admin {
            obj.insert("user_id".into(), Value::String(session_user_id(claims)));
        }
        if rule.scope_agent {
            if let Some(agent) = obj.get("agent").and_then(|v| v.as_str()) {
                let scoped = scope_agent_name(claims, agent);
                obj.insert("agent".into(), Value::String(scoped));
            }
        }
    }
    Some(body)
}

/// Remove list items the caller may not see.
pub(crate) fn filter_items(claims: &Claims, filter: Filter, value: &mut Value) {
    if claims.role == Role::Admin || filter == Filter::None {
        return;
    }
    let uid = session_user_id(claims);
    if let Some(items) = value.get_mut("items").and_then(|v| v.as_array_mut()) {
        items.retain(|item| match filter {
            Filter::GoalAgents => item
                .get("agent")
                .and_then(|n| n.as_str())
                .is_none_or(|n| agent_visible(claims, n)),
            Filter::ScheduleUsers => item
                .get("user_id")
                .and_then(|u| u.as_str())
                .is_none_or(|u| u == uid),
            Filter::None => true,
        });
    }
}

fn error(status: StatusCode, msg: &str) -> Response {
    (status, Json(json!({ "error": msg }))).into_response()
}

/// `ANY /api/agent/{rest}`: see the module docs.
pub async fn gateway(
    RequireRead(claims): RequireRead,
    State(state): State<Arc<AppState>>,
    method: Method,
    Path(rest): Path<String>,
    Query(query): Query<HashMap<String, String>>,
    body: Option<Json<Value>>,
) -> Response {
    let Some(rule) = classify(&method, &rest) else {
        return error(StatusCode::NOT_FOUND, "no such agent route");
    };
    match rule.access {
        Access::Read => {}
        Access::Write => {
            if !claims.role.can_write() {
                return error(StatusCode::FORBIDDEN, "write access required");
            }
            if security::trial::is_expired() {
                return error(StatusCode::PAYMENT_REQUIRED, "evaluation trial has expired");
            }
        }
        Access::Admin => {
            if claims.role != Role::Admin {
                return error(StatusCode::FORBIDDEN, "admin access required");
            }
        }
    }

    // The runtime does not check the owner of an id for an operator, so do it here.
    if claims.role != Role::Admin && rule.owned != Owned::No {
        let id = rest.split('/').nth(1).unwrap_or_default();
        let (kind, path) = match rule.owned {
            Owned::Goal => ("goal", format!("/v1/goals/{id}")),
            _ => ("thread", format!("/v1/threads/{id}")),
        };
        match proxy_json(&state, Method::GET, &path, None, None).await {
            Ok((status, value)) if status.is_success() => {
                let uid = session_user_id(&claims);
                let mine = value.get("user_id").and_then(|u| u.as_str()) == Some(uid.as_str());
                let visible = value
                    .get("agent")
                    .and_then(|a| a.as_str())
                    .is_none_or(|a| agent_visible(&claims, a));
                if !mine || !visible {
                    return error(StatusCode::NOT_FOUND, &format!("{kind} not found"));
                }
            }
            Ok((status, value)) => return json_response(status, value),
            Err(resp) => return resp,
        }
    }

    let q = upstream_query(&claims, &rule, query);
    let body = upstream_body(&claims, &rule, body.map(|Json(v)| v));

    if rule.filter == Filter::None {
        return proxy(&state, method, &rule.upstream, Some(&q), body, None).await;
    }
    match proxy_json(&state, method, &rule.upstream, Some(&q), body).await {
        Ok((status, mut value)) => {
            filter_items(&claims, rule.filter, &mut value);
            json_response(status, value)
        }
        Err(resp) => resp,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "8bb0203c-1798-4884-8602-b80ca2c02fe9";

    fn claims(role: Role, sub: &str, tenant: Option<&str>) -> Claims {
        Claims {
            sub: sub.into(),
            role,
            exp: usize::MAX,
            jti: "t".into(),
            tenant: tenant.map(str::to_string),
        }
    }

    fn get(rest: &str) -> Option<Rule> {
        classify(&Method::GET, rest)
    }

    #[test]
    fn evals_are_admin_only_and_map_to_the_runtime() {
        for (m, path, upstream) in [
            (Method::GET, "evals".to_string(), "/v1/evals".to_string()),
            (Method::POST, "evals".to_string(), "/v1/evals".to_string()),
            (
                Method::GET,
                "eval-runs".to_string(),
                "/v1/eval-runs".to_string(),
            ),
            (
                Method::DELETE,
                format!("evals/{ID}"),
                format!("/v1/evals/{ID}"),
            ),
            (
                Method::POST,
                format!("evals/{ID}/run"),
                format!("/v1/evals/{ID}/run"),
            ),
        ] {
            let r = classify(&m, &path).unwrap_or_else(|| panic!("{m} {path}"));
            assert_eq!(r.access, Access::Admin);
            assert_eq!(r.upstream, upstream);
        }
        assert!(classify(&Method::POST, "evals/not-an-id/run").is_none());
        let patch = classify(&Method::PATCH, &format!("evals/{ID}")).unwrap();
        assert_eq!(
            (patch.access, patch.upstream.as_str()),
            (Access::Admin, format!("/v1/evals/{ID}").as_str())
        );
        assert_eq!(get("feedback").unwrap().access, Access::Admin);
        assert_eq!(get("evidence").unwrap().access, Access::Admin);
        let shadow = classify(&Method::POST, "agents/code-fixer/shadow").unwrap();
        assert_eq!(shadow.access, Access::Admin);
        assert_eq!(shadow.upstream, "/v1/agents/code-fixer/shadow");
        assert_eq!(get("shadow-runs").unwrap().upstream, "/v1/shadow-runs");
        assert_eq!(
            get(&format!("shadow-runs/{ID}")).unwrap().access,
            Access::Admin
        );
        assert!(get("agents/code-fixer/shadow").is_none());
        assert!(classify(&Method::PUT, "evals").is_none());
        assert!(classify(&Method::GET, &format!("evals/{ID}/run")).is_none());
    }

    #[test]
    fn the_kill_switch_is_admin_only_to_change_and_readable_by_everyone() {
        assert_eq!(get("halt").unwrap().access, Access::Read);
        for (m, path, upstream) in [
            (Method::POST, "halt".to_string(), "/v1/halt".to_string()),
            (Method::DELETE, "halt".to_string(), "/v1/halt".to_string()),
            (
                Method::POST,
                "agents/code-fixer/pause".to_string(),
                "/v1/agents/code-fixer/pause".to_string(),
            ),
            (
                Method::DELETE,
                "agents/code-fixer/pause".to_string(),
                "/v1/agents/code-fixer/pause".to_string(),
            ),
        ] {
            let r = classify(&m, &path).unwrap_or_else(|| panic!("{m} {path}"));
            assert_eq!(r.access, Access::Admin);
            assert_eq!(r.upstream, upstream);
        }
        assert!(classify(&Method::PUT, "halt").is_none());
        assert!(classify(&Method::GET, "agents/code-fixer/pause").is_none());
    }

    #[test]
    fn agent_versions_are_readable_and_promote_is_admin_only() {
        let v = classify(&Method::GET, "agents/code-fixer/versions").unwrap();
        assert_eq!(v.upstream, "/v1/agents/code-fixer/versions");
        assert_eq!(v.access, Access::Read);
        let p = classify(&Method::POST, "agents/code-fixer/promote").unwrap();
        assert_eq!(p.upstream, "/v1/agents/code-fixer/promote");
        assert_eq!(p.access, Access::Admin);
        assert!(classify(&Method::GET, "agents/code-fixer/promote").is_none());
        assert!(classify(&Method::POST, "agents/code-fixer/versions").is_none());
        assert!(classify(&Method::GET, "agents/../versions").is_none());
        assert!(classify(&Method::POST, "agents/a%2fb/promote").is_none());
    }

    #[test]
    fn maps_each_resource_to_its_runtime_route() {
        assert_eq!(get("goals").unwrap().upstream, "/v1/goals");
        assert_eq!(
            get(&format!("goals/{ID}")).unwrap().upstream,
            format!("/v1/goals/{ID}")
        );
        assert_eq!(get("threads").unwrap().upstream, "/v1/threads");
        assert_eq!(get("memory").unwrap().upstream, "/v1/memory");
        assert_eq!(get("schedules").unwrap().upstream, "/v1/schedules");
        assert_eq!(get("usage").unwrap().upstream, "/v1/usage");
        assert_eq!(get("tool-servers").unwrap().upstream, "/v1/mcp/servers");
        assert_eq!(
            classify(&Method::POST, &format!("goals/{ID}/plan/accept"))
                .unwrap()
                .upstream,
            format!("/v1/goals/{ID}/plan/accept")
        );
        assert_eq!(
            classify(&Method::PUT, "memory/settings").unwrap().upstream,
            "/v1/memory/settings"
        );
    }

    #[test]
    fn unknown_routes_wrong_methods_and_bad_ids_are_refused() {
        assert!(get("sessions").is_none());
        assert!(get("goals/not-a-uuid").is_none());
        assert!(get("goals/../sessions").is_none());
        assert!(get("goals//x").is_none());
        assert!(get("").is_none());
        assert!(classify(&Method::DELETE, "goals").is_none());
        assert!(classify(&Method::POST, "usage").is_none());
        assert!(classify(&Method::DELETE, "model-grants/short").is_none());
        assert!(get("tool-servers/a%2fb").is_none());
        // A path hidden behind an id cannot smuggle another route.
        assert!(get(&format!("goals/{ID}/advance")).is_none());
    }

    #[test]
    fn roles_match_the_risk_of_each_route() {
        assert_eq!(get("goals").unwrap().access, Access::Read);
        assert_eq!(
            classify(&Method::POST, "goals").unwrap().access,
            Access::Write
        );
        assert_eq!(
            classify(&Method::POST, "schedules").unwrap().access,
            Access::Admin
        );
        assert_eq!(get("tool-servers").unwrap().access, Access::Admin);
        assert_eq!(
            get("tool-servers/files/dry-run").unwrap().upstream,
            "/v1/mcp/servers/files/dry-run"
        );
        assert_eq!(get("model-usage").unwrap().access, Access::Admin);
        assert_eq!(
            classify(&Method::PUT, "tool-servers/x").unwrap().access,
            Access::Admin
        );
        let key = "a".repeat(64);
        assert_eq!(
            classify(&Method::DELETE, &format!("model-grants/{key}"))
                .unwrap()
                .access,
            Access::Admin
        );
    }

    #[test]
    fn id_routes_for_goals_and_threads_check_the_owner() {
        assert_eq!(get(&format!("goals/{ID}")).unwrap().owned, Owned::Goal);
        assert_eq!(
            get(&format!("threads/{ID}/messages")).unwrap().owned,
            Owned::Thread
        );
        assert_eq!(get("goals").unwrap().owned, Owned::No);
    }

    #[test]
    fn a_non_admin_cannot_name_another_user() {
        let r = get("memory").unwrap();
        let q = HashMap::from([("user_id".to_string(), "bob".to_string())]);
        let out = upstream_query(&claims(Role::User, "Alice", None), &r, q);
        assert_eq!(out["user_id"], "alice");
    }

    #[test]
    fn an_admin_may_name_a_user_and_defaults_to_themselves() {
        let r = get("memory").unwrap();
        let a = claims(Role::Admin, "root", None);
        let named = upstream_query(&a, &r, HashMap::from([("user_id".into(), "bob".into())]));
        assert_eq!(named["user_id"], "bob");
        let own = upstream_query(&a, &r, HashMap::new());
        assert_eq!(own["user_id"], "root");
    }

    #[test]
    fn user_id_is_dropped_on_routes_that_are_not_per_user() {
        let r = get("model-usage").unwrap();
        let q = HashMap::from([("user_id".to_string(), "bob".to_string())]);
        assert!(!upstream_query(&claims(Role::Admin, "root", None), &r, q).contains_key("user_id"));
    }

    #[test]
    fn body_owner_and_tenant_agent_are_stamped_for_a_user() {
        let r = classify(&Method::POST, "goals").unwrap();
        let c = claims(Role::User, "Alice", Some("acme"));
        let out = upstream_body(
            &c,
            &r,
            Some(json!({ "title": "t", "agent": "summarize", "user_id": "bob" })),
        )
        .unwrap();
        assert_eq!(out["user_id"], "alice");
        assert_eq!(out["agent"], "t.acme.summarize");
    }

    #[test]
    fn an_admin_body_is_left_alone() {
        let r = classify(&Method::POST, "goals").unwrap();
        let c = claims(Role::Admin, "root", Some("acme"));
        let out = upstream_body(
            &c,
            &r,
            Some(json!({ "agent": "summarize", "user_id": "bob" })),
        )
        .unwrap();
        assert_eq!(out["agent"], "summarize");
        assert_eq!(out["user_id"], "bob");
    }

    #[test]
    fn list_filters_hide_other_tenants_and_other_users() {
        let c = claims(Role::User, "alice", Some("acme"));
        let mut goals = json!({ "items": [
            { "agent": "t.acme.a" }, { "agent": "t.other.b" }
        ]});
        filter_items(&c, Filter::GoalAgents, &mut goals);
        assert_eq!(goals["items"].as_array().unwrap().len(), 1);

        let mut schedules = json!({ "items": [
            { "user_id": "alice" }, { "user_id": "bob" }, {}
        ]});
        filter_items(&c, Filter::ScheduleUsers, &mut schedules);
        assert_eq!(schedules["items"].as_array().unwrap().len(), 2);

        let mut all = json!({ "items": [{ "user_id": "bob" }] });
        filter_items(
            &claims(Role::Admin, "root", None),
            Filter::ScheduleUsers,
            &mut all,
        );
        assert_eq!(all["items"].as_array().unwrap().len(), 1);
    }
}
