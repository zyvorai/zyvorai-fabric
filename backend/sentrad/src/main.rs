// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

mod daemon;

use anyhow::Result;
use daemon::Daemon;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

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
    // rustls 0.23 requires an explicit process-level CryptoProvider when more
    // than one backend (aws-lc-rs via jsonwebtoken, ring via axum-server TLS)
    // is linked. Install aws-lc-rs before any TLS acceptor is constructed.
    rustls::crypto::aws_lc_rs::default_provider()
        .install_default()
        .expect("failed to install rustls aws-lc-rs CryptoProvider");

    // Initialize tracing with SENTRAD_LOG_LEVEL or RUST_LOG support
    // Priority: SENTRAD_LOG_LEVEL > RUST_LOG > default (info)
    //
    // The directive used to be scoped to just `sentrad=` (+
    // `tower_http=`) -- since the workspace's dozens of other crates
    // (networking, dns-policy, vm-firewall, packet-mirror, ...) all live
    // under their own crate names, not `sentrad::`, EVERY
    // tracing::info!/warn!/error! call in any of them was silently
    // dropped in production. Found live: a `tracing::info!` added to
    // networking::lib.rs to debug a bridge STP issue never appeared in
    // `journalctl -u zyvor-fabricd` at all, at any level. Default to
    // `{level}` with no target prefix (applies workspace-wide, matching
    // every first-party crate without having to enumerate them), and
    // dial down the known-noisiest transport/runtime dependencies
    // explicitly rather than trying to allowlist every first-party crate
    // by name.
    let noisy_deps =
        "h2=warn,hyper=warn,hyper_util=warn,tokio_util=warn,rustls=warn,want=warn,mio=warn";
    let env_filter = if let Ok(level) = std::env::var("SENTRAD_LOG_LEVEL") {
        tracing_subscriber::EnvFilter::new(format!("{level},{noisy_deps}"))
    } else {
        tracing_subscriber::EnvFilter::try_from_default_env()
            .unwrap_or_else(|_| format!("info,{noisy_deps}").into())
    };

    tracing_subscriber::registry()
        .with(env_filter)
        .with(tracing_subscriber::fmt::layer())
        .init();

    tracing::info!("Starting zyvor-fabricd");
    tracing::info!("Press Ctrl+C to quit");
    tracing::debug!("Debug logging enabled");

    let daemon = Daemon::new()?;
    daemon.start().await?;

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
