// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

use anyhow::Result;
use sentra_agent_runtime::{app, config::Config, egress, pool, AppState};
use tower_http::trace::TraceLayer;

/// Before the Sentra rename the environment variables were `ZYVOR_FABRIC_*` and `ZYVOR_FABRICD_*`. Keep honouring them so an
/// existing service file or env file still works: each old name is copied to its new name unless the new one is already set.
/// The new name for a pre-rename environment variable, if `key` is one.
fn legacy_env_name(key: &str) -> Option<String> {
    if let Some(rest) = key.strip_prefix("ZYVOR_FABRICD_") {
        Some(format!("SENTRAD_{rest}"))
    } else {
        key.strip_prefix("ZYVOR_FABRIC_")
            .map(|rest| format!("SENTRA_{rest}"))
    }
}

fn apply_legacy_env() {
    for (key, value) in std::env::vars() {
        if let Some(new) = legacy_env_name(&key) {
            if std::env::var_os(&new).is_none() {
                std::env::set_var(&new, value);
            }
        }
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    apply_legacy_env();
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .init();

    let config = Config::from_env()?;
    let public_addr = config.listen;
    let egress_addr = config.egress_listen;
    let state = AppState::from_config(config).await?;
    sentra_agent_runtime::otlp::init(state.egress_http.clone());
    sentra_agent_runtime::run_events::init(state.egress_http.clone());

    let public = app::public_router(state.clone()).layer(TraceLayer::new_for_http());
    let broker = egress::broker_router(state.clone()).layer(TraceLayer::new_for_http());

    sentra_agent_runtime::evals::close_interrupted(&state).await;
    tokio::spawn(sentra_agent_runtime::evals::nightly_loop(state.clone()));
    tokio::spawn(sentra_agent_runtime::evidence::schedule_loop(state.clone()));
    tokio::spawn(app::sync_loop(state.clone()));
    tokio::spawn(app::auto_hibernate_loop(state.clone()));
    tokio::spawn(app::expiry_loop(state.clone()));
    tokio::spawn(app::terminal_cleanup_loop(state.clone()));
    tokio::spawn(sentra_agent_runtime::schedules::schedule_loop(
        state.clone(),
    ));
    tokio::spawn(sentra_agent_runtime::triggers::trigger_loop(state.clone()));
    tokio::spawn(sentra_agent_runtime::workstations::workstation_loop(
        state.clone(),
    ));
    tokio::spawn(pool::warm_pool_loop(state.clone()));
    tokio::spawn(sentra_agent_runtime::goal_worker::goal_loop(state.clone()));
    tokio::spawn(sentra_agent_runtime::retention::retention_loop(
        state.clone(),
    ));

    let public_listener = tokio::net::TcpListener::bind(public_addr).await?;
    let egress_listener = tokio::net::TcpListener::bind(egress_addr).await?;
    if let Some(proxy_addr) = state.config.proxy_listen {
        let proxy_listener = tokio::net::TcpListener::bind(proxy_addr).await?;
        tracing::info!(%proxy_addr, "Fabric Agent Runtime CONNECT proxy listening");
        tokio::spawn(sentra_agent_runtime::proxy::serve(
            state.clone(),
            proxy_listener,
        ));
    }
    tracing::info!(%public_addr, "Fabric Agent Runtime API listening");
    tracing::info!(%egress_addr, "Fabric Agent Runtime egress broker listening");

    tokio::try_join!(
        axum::serve(public_listener, public),
        axum::serve(
            egress_listener,
            broker.into_make_service_with_connect_info::<std::net::SocketAddr>(),
        ),
    )?;
    Ok(())
}

#[cfg(test)]
mod legacy_env_tests {
    use super::legacy_env_name;

    #[test]
    fn old_names_map_to_new_ones() {
        assert_eq!(
            legacy_env_name("ZYVOR_FABRICD_LISTEN").as_deref(),
            Some("SENTRAD_LISTEN")
        );
        assert_eq!(
            legacy_env_name("ZYVOR_FABRIC_TOKEN").as_deref(),
            Some("SENTRA_TOKEN")
        );
        assert_eq!(legacy_env_name("SENTRAD_LISTEN"), None);
        assert_eq!(legacy_env_name("PATH"), None);
    }
}
