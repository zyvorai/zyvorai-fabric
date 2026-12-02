// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Public product identity for the sign-in screen (no auth required).

use axum::Json;
use serde::Serialize;

/// What an unauthenticated caller may learn: the product name only. Host
/// name, deploy mode, Kubernetes namespace, listen address and version are
/// reconnaissance data and are not served before login.
#[derive(Debug, Serialize)]
pub struct InstanceInfo {
    pub product: String,
    pub product_id: String,
}

/// GET /api/instance -- public product identity for the login UI.
pub async fn get_instance() -> Json<InstanceInfo> {
    Json(InstanceInfo {
        product: "Zyvor Fabric".into(),
        product_id: "zyvor-fabric".into(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn unauthenticated_instance_info_does_not_leak_host_details() {
        let v = serde_json::to_value(get_instance().await.0).unwrap();
        let obj = v.as_object().unwrap();
        for k in [
            "hostname",
            "deploy_mode",
            "deploy_label",
            "kubernetes",
            "kubernetes_namespace",
            "listen",
            "version",
        ] {
            assert!(!obj.contains_key(k), "{k} must not be served pre-auth");
        }
        assert_eq!(obj["product"], "Zyvor Fabric");
    }
}
