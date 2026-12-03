// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! The web console's "create" forms send only what the user typed: ids,
//! timestamps and initial state are the daemon's to fill in. Each body here is
//! the one a form sends; all of them used to be rejected with 422.

use serde::de::DeserializeOwned;
use serde_json::{json, Value};

fn accepts<T: DeserializeOwned>(body: Value) {
    if let Err(e) = serde_json::from_value::<T>(body.clone()) {
        panic!("{} rejected {body}: {e}", std::any::type_name::<T>());
    }
}

#[test]
fn console_create_forms_are_accepted() {
    accepts::<lifecycle_manager::Baseline>(json!({"name": "b", "baseline_type": "patch"}));
    accepts::<certificate_manager::CertificateAuthority>(
        json!({"name": "ca", "ca_type": "internal"}),
    );
    accepts::<predictive_drs::AffinityRule>(json!({
        "cluster_id": "default", "name": "r", "rule_type": "VmToVmAffinity",
        "enforcement": "Preferred", "vm_names": ["a", "b"]
    }));
    accepts::<replication::ReplicationSite>(
        json!({"name": "s", "endpoint": "https://s.example.com", "site_type": "recovery"}),
    );
    accepts::<replication::ReplicationConfig>(json!({
        "vm_name": "web-01", "source_site_id": "a", "target_site_id": "b", "rpo_minutes": 15
    }));
    accepts::<site_recovery::RecoveryPlan>(json!({
        "name": "p", "source_site_id": "a", "target_site_id": "b",
        "priority_groups": [{"priority": 1, "name": "g", "vm_names": ["web-01"]}]
    }));
    accepts::<content_library::CreateLibraryRequest>(
        json!({"name": "l", "library_type": "local", "storage_path": "/var/lib/machines/l"}),
    );
}

#[test]
fn affinity_rules_are_enabled_unless_said_otherwise() {
    let rule: predictive_drs::AffinityRule = serde_json::from_value(json!({
        "name": "r", "cluster_id": "default", "rule_type": "VmToVmAffinity",
        "enforcement": "Required", "vm_names": []
    }))
    .unwrap();
    assert!(rule.enabled);
}
