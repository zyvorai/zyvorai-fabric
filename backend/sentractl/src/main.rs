// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

mod cli;
mod help;
mod packetflow;
mod style;

use anyhow::Result;
use clap::FromArgMatches;
use cli::Cli;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

/// Before the Sentra rename the environment variables were `ZYVOR_FABRIC_*` and `ZYVOR_FABRICD_*`. Keep honouring them so an
/// existing service file or env file still works: each old name is copied to its new name unless the new one is already set.
fn apply_legacy_env() {
    for (key, value) in std::env::vars() {
        let new = if let Some(rest) = key.strip_prefix("ZYVOR_FABRICD_") {
            format!("SENTRAD_{rest}")
        } else if let Some(rest) = key.strip_prefix("ZYVOR_FABRIC_") {
            format!("SENTRA_{rest}")
        } else {
            continue;
        };
        if std::env::var_os(&new).is_none() {
            std::env::set_var(&new, value);
        }
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    apply_legacy_env();
    // Initialize tracing with SENTRAD_LOG_LEVEL or RUST_LOG support
    let env_filter = if let Ok(level) = std::env::var("SENTRAD_LOG_LEVEL") {
        tracing_subscriber::EnvFilter::new(format!("sentractl={level}"))
    } else {
        tracing_subscriber::EnvFilter::try_from_default_env()
            .unwrap_or_else(|_| "sentractl=warn".into())
    };

    tracing_subscriber::registry()
        .with(env_filter)
        .with(tracing_subscriber::fmt::layer().with_target(false))
        .init();

    tracing::debug!("sentractl starting");

    let mut cmd = Cli::command_with_grouped_help();
    let matches = cmd.get_matches_mut();
    let cli = Cli::from_arg_matches(&matches)?;
    cli.run().await
}
