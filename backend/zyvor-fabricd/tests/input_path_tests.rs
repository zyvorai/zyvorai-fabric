// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Router tests: request strings that become file names or paths are validated.

use axum::{
    body::Body,
    http::{Request, StatusCode},
    Router,
};
use serde_json::{json, Value};
use tower::ServiceExt;

mod common;

async fn post(app: &Router, uri: &str, body: Value) -> (StatusCode, Value) {
    let request = Request::builder()
        .method("POST")
        .uri(uri)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn create_vm(app: &Router, name: &str) {
    let body = json!({"name": name, "image": "t.qcow2", "cpus": 1, "memory": 512});
    let (status, value) = post(app, "/api/vms", body).await;
    assert_eq!(status, StatusCode::CREATED, "{value}");
}

fn cloud_init(instance_id: &str) -> Value {
    json!({"instance_id": instance_id, "hostname": "h", "user_data": "packages: [curl]\n"})
}

#[tokio::test]
async fn cloud_init_instance_id_must_be_a_plain_name() {
    let app = common::create_test_app_with_role(security::Role::User).await;
    create_vm(&app, "ci-ids").await;
    let outside = std::env::temp_dir().join(format!("zyvor-ci-outside-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&outside);

    let absolute = outside.display().to_string();
    for id in [absolute.as_str(), "../escaped", "a/b", "..", ""] {
        let (status, value) = post(&app, "/api/vms/ci-ids/cloud-init", cloud_init(id)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{id:?}: {value}");
    }
    assert!(!outside.exists());
}

#[tokio::test]
async fn cloud_init_needs_an_existing_vm_and_keeps_vms_apart() {
    let app = common::create_test_app_with_role(security::Role::User).await;
    let (status, value) = post(&app, "/api/vms/ci-missing/cloud-init", cloud_init("i-1")).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "{value}");

    create_vm(&app, "ci-one").await;
    create_vm(&app, "ci-two").await;
    let mut paths = Vec::new();
    for vm in ["ci-one", "ci-two"] {
        let uri = format!("/api/vms/{vm}/cloud-init");
        let (status, value) = post(&app, &uri, cloud_init("shared")).await;
        // 500 only where no ISO tool is installed.
        if status == StatusCode::OK {
            paths.push(value["iso_path"].as_str().unwrap().to_string());
        }
    }
    if let [one, two] = paths.as_slice() {
        assert_ne!(one, two);
        assert!(
            one.ends_with("/cloud-init/ci-one/shared/cloud-init.iso"),
            "{one}"
        );
    }
}

#[tokio::test]
async fn content_library_item_names_are_validated_before_downloading() {
    let app = common::create_test_app_with_role(security::Role::User).await;
    let (status, value) = post(
        &app,
        "/api/content-library/libraries/none/download",
        json!({"url": "https://example.com/x.img", "name": ""}),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{value}");
}

async fn stored_packages(app: &Router, vm: &str) -> Value {
    let request = Request::builder()
        .uri(format!("/api/vms/{vm}"))
        .body(Body::empty())
        .unwrap();
    let response = app.clone().oneshot(request).await.unwrap();
    let bytes = axum::body::to_bytes(response.into_body(), usize::MAX)
        .await
        .unwrap();
    let vm: Value = serde_json::from_slice(&bytes).unwrap();
    vm["cloud_init_packages"].clone()
}

/// Needs `genisoimage` or `mkisofs`.
#[tokio::test]
async fn refused_or_failed_cloud_init_requests_keep_stored_settings() {
    let (app, state) =
        common::create_test_app_with_history("ci-keep", Default::default(), Default::default())
            .await;
    create_vm(&app, "ci-keep").await;
    let uri = "/api/vms/ci-keep/cloud-init";
    let (status, value) = post(&app, uri, cloud_init("first")).await;
    assert_eq!(status, StatusCode::OK, "{value}");
    assert_eq!(stored_packages(&app, "ci-keep").await, json!(["curl"]));

    let mut nested = String::from("a0: &a0 [x, x, x, x, x, x, x, x, x, x]\n");
    for i in 1..12 {
        let items = vec![format!("*a{}", i - 1); 10].join(", ");
        nested.push_str(&format!("a{i}: &a{i} [{items}]\n"));
    }
    let body = json!({"instance_id": "second", "hostname": "h", "user_data": nested});
    let (status, value) = post(&app, uri, body).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{value}");
    assert_eq!(stored_packages(&app, "ci-keep").await, json!(["curl"]));

    // A file where the instance directory belongs makes generation fail.
    let blocked =
        std::path::Path::new(&state.config.storage.path).join("cloud-init/ci-keep/blocked");
    std::fs::write(&blocked, "").unwrap();
    let body =
        json!({"instance_id": "blocked", "hostname": "other", "user_data": "packages: [vim]\n"});
    let (status, value) = post(&app, uri, body).await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{value}");
    assert_eq!(stored_packages(&app, "ci-keep").await, json!(["curl"]));
}
