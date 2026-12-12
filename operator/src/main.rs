// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

mod controller;
mod crd;
mod error;
mod reconcile;

use anyhow::Result;
use kube::Client;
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
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "sentra_operator=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    tracing::info!(
        "Starting zyvor-fabricd Kubernetes operator; AI kinds: {}",
        crate::crd::production_ai_kinds().join(", ")
    );

    // kube and reqwest pull in rustls with both the `ring` and `aws-lc-rs`
    // crypto-provider backends available transitively, so rustls can't pick
    // one on its own and panics on the first TLS handshake unless a process
    // default is installed explicitly.
    rustls::crypto::ring::default_provider()
        .install_default()
        .expect("no other rustls CryptoProvider installed yet");

    let client = Client::try_default().await?;

    controller::run(client).await?;

    Ok(())
}
