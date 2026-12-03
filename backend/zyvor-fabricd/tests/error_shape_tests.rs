// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Acceptance-run regressions: error responses are JSON, machine endpoints are
//! never the SPA shell, and a down FluxVM is 503 rather than 500.

use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use tower::ServiceExt;

mod common;

async fn call(req: Request<Body>) -> (StatusCode, Option<String>, String) {
    let app = common::create_test_app().await;
    let resp = app.oneshot(req).await.unwrap();
    let status = resp.status();
    let ct = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    (status, ct, String::from_utf8_lossy(&body).to_string())
}

#[tokio::test]
async fn malformed_login_json_is_json_error() {
    let req = Request::builder()
        .method("POST")
        .uri("/api/auth/login")
        .header("content-type", "application/json")
        .body(Body::from("{not json"))
        .unwrap();
    let (status, ct, body) = call(req).await;
    assert!(status.is_client_error(), "{status}");
    assert!(ct.unwrap_or_default().starts_with("application/json"));
    let v: serde_json::Value = serde_json::from_str(&body).expect("json body");
    assert!(
        v.get("error").is_some() || v.get("error_code").is_some(),
        "{body}"
    );
}

#[tokio::test]
async fn openapi_and_healthz_are_not_spa_html() {
    for path in ["/openapi.json", "/healthz"] {
        let req = Request::builder().uri(path).body(Body::empty()).unwrap();
        let (_s, ct, body) = call(req).await;
        assert!(
            !ct.unwrap_or_default().contains("text/html") && !body.contains("<!doctype html"),
            "{path} returned SPA HTML"
        );
    }
}

#[tokio::test]
async fn vm_pools_with_fluxvm_down_is_503_json() {
    let req = Request::builder()
        .uri("/api/vm-pools")
        .body(Body::empty())
        .unwrap();
    let (status, ct, body) = call(req).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{body}");
    assert!(ct.unwrap_or_default().starts_with("application/json"));
}

#[tokio::test]
async fn one_vm_pool_with_fluxvm_down_is_503_json() {
    for (method, uri, body) in [
        ("GET", "/api/vm-pools/warm", ""),
        ("DELETE", "/api/vm-pools/warm", ""),
        (
            "POST",
            "/api/vm-pools/warm/claim",
            r#"{"name":"claimed-1"}"#,
        ),
    ] {
        let req = Request::builder()
            .method(method)
            .uri(uri)
            .header("content-type", "application/json")
            .body(Body::from(body))
            .unwrap();
        let (status, _ct, body) = call(req).await;
        assert_eq!(
            status,
            StatusCode::SERVICE_UNAVAILABLE,
            "{method} {uri}: {body}"
        );
        assert!(body.contains("backend_unavailable"), "{body}");
    }
}
