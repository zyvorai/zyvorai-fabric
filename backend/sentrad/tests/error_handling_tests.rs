// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Error-shape regressions: missing VMs are 404 on every lifecycle route,
//! unknown `/api/*` paths are a JSON 404 (not the SPA shell), and the
//! security headers are present.

use axum::{
    body::Body,
    http::{header, Request, StatusCode},
};
use tower::ServiceExt;

mod common;

async fn call(method: &str, uri: &str, headers: &[(&str, &str)]) -> axum::response::Response {
    let app = common::create_test_app().await;
    let mut b = Request::builder().method(method).uri(uri);
    for (k, v) in headers {
        b = b.header(*k, *v);
    }
    app.oneshot(b.body(Body::empty()).unwrap()).await.unwrap()
}

async fn json_body(resp: axum::response::Response) -> serde_json::Value {
    let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    serde_json::from_slice(&bytes).unwrap_or_else(|_| panic!("not JSON: {bytes:?}"))
}

#[tokio::test]
async fn missing_vm_is_404_with_standard_error_shape() {
    for (method, uri) in [
        ("POST", "/api/vms/nope/start"),
        ("POST", "/api/vms/nope/stop"),
        ("POST", "/api/vms/nope/pause"),
        ("POST", "/api/vms/nope/resume"),
        ("POST", "/api/vms/nope/restart"),
        ("DELETE", "/api/vms/nope"),
        ("GET", "/api/vms/nope/snapshots"),
        ("GET", "/api/vms/nope/snapshots/tree"),
    ] {
        let resp = call(method, uri, &[]).await;
        assert_eq!(resp.status(), StatusCode::NOT_FOUND, "{method} {uri}");
        let body = json_body(resp).await;
        assert_eq!(body["error_code"], "not_found", "{method} {uri}: {body}");
        assert!(body["error"].is_string(), "{method} {uri}: {body}");
    }
}

#[tokio::test]
async fn missing_vm_start_stores_nothing() {
    // 404 before the Starting state is written or a task is spawned.
    let (app, state) =
        common::create_test_app_with_history("errs", Default::default(), Default::default()).await;
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/vms/ghost-vm/start")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::NOT_FOUND);
    assert!(state.store.get_vm("ghost-vm").unwrap().is_none());
}

#[tokio::test]
async fn unknown_api_paths_are_json_404() {
    for uri in [
        "/api/nonexistent",
        "/api/jobs/nope",
        "/api/vms/nope/disks",
        "/api/v1/nonexistent",
        "/api",
        "/scim/v2/nonexistent",
    ] {
        let resp = call("GET", uri, &[]).await;
        assert_eq!(resp.status(), StatusCode::NOT_FOUND, "{uri}");
        assert_eq!(
            resp.headers().get(header::CONTENT_TYPE).unwrap(),
            "application/json",
            "{uri}"
        );
        let body = json_body(resp).await;
        assert_eq!(body["error_code"], "not_found", "{uri}");
    }
    // Any method, not only GET.
    let resp = call("POST", "/api/nonexistent", &[]).await;
    assert_eq!(resp.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn spa_client_routes_are_not_api_errors() {
    // Without a built SPA on the test host these are plain static-file
    // responses; what matters is they are not the JSON API 404.
    for uri in ["/app/network", "/login", "/apple"] {
        let resp = call("GET", uri, &[]).await;
        let ct = resp
            .headers()
            .get(header::CONTENT_TYPE)
            .map(|v| v.to_str().unwrap().to_string())
            .unwrap_or_default();
        assert!(!ct.starts_with("application/json"), "{uri}: {ct}");
    }
}

#[tokio::test]
async fn openstack_root_is_json_for_api_clients_but_spa_for_browsers() {
    let resp = call("GET", "/network", &[("accept", "application/json")]).await;
    assert_eq!(resp.status(), StatusCode::OK);
    assert!(json_body(resp).await.get("versions").is_some());

    let resp = call("GET", "/network", &[("accept", "text/html,*/*;q=0.8")]).await;
    let ct = resp
        .headers()
        .get(header::CONTENT_TYPE)
        .map(|v| v.to_str().unwrap().to_string())
        .unwrap_or_default();
    assert!(!ct.starts_with("application/json"), "browser got {ct}");

    // Versioned API paths are untouched even for a browser Accept header.
    let resp = call("GET", "/network/v2.0/networks", &[("accept", "text/html")]).await;
    assert_ne!(resp.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn security_headers_present_and_hsts_only_over_https() {
    let resp = call("GET", "/health", &[]).await;
    let h = resp.headers();
    assert_eq!(h["x-content-type-options"], "nosniff");
    assert_eq!(h["x-frame-options"], "DENY");
    assert_eq!(h["referrer-policy"], "strict-origin-when-cross-origin");
    let csp = h["content-security-policy"].to_str().unwrap();
    assert!(csp.contains("default-src 'self'"));
    assert!(csp.contains("frame-ancestors 'none'"));
    assert!(!csp.contains("script-src 'self' 'unsafe-inline'"));
    assert!(h.get("strict-transport-security").is_none());

    let resp = call("GET", "/health", &[("x-forwarded-proto", "https")]).await;
    assert!(resp.headers().get("strict-transport-security").is_some());
}

#[tokio::test]
async fn instance_endpoint_is_minimal() {
    let resp = call("GET", "/api/instance", &[]).await;
    assert_eq!(resp.status(), StatusCode::OK);
    let body = json_body(resp).await;
    assert!(body.get("hostname").is_none() && body.get("deploy_mode").is_none());
}
