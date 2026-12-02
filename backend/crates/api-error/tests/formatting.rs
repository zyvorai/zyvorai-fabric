// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

use api_error::*;

#[test]
fn friendly_code_known_and_unknown() {
    assert_eq!(
        friendly_error_code("not_found"),
        "The requested resource was not found"
    );
    assert_eq!(
        friendly_error_code("forbidden"),
        "You do not have permission for this action"
    );
    assert_eq!(friendly_error_code("some_new_code"), "some new code");
    assert_eq!(friendly_error_code(""), "");
}

#[test]
fn sanitize_empty_and_whitespace() {
    assert_eq!(sanitize_error_text(""), "");
    assert_eq!(sanitize_error_text("  \n\t "), "");
}

#[test]
fn sanitize_replaces_html_documents() {
    for html in [
        "<!DOCTYPE html><html><body>502</body></html>",
        "<HTML><head></head></HTML>",
        "oops </html>",
    ] {
        let out = sanitize_error_text(html);
        assert!(out.contains("HTML error page"), "{html:?} -> {out}");
        assert!(!out.contains('<'));
    }
}

#[test]
fn sanitize_strips_tags_from_fragments() {
    let out = sanitize_error_text(
        "<b><i><u>Bad</u></i></b> gateway <em>timeout</em> while <code>proxying</code>",
    );
    assert!(!out.contains('<') && !out.contains('>'), "{out}");
    assert!(out.contains("Bad") && out.contains("timeout"));
}

#[test]
fn sanitize_keeps_plain_text_and_truncates_at_600_chars() {
    assert_eq!(sanitize_error_text("  disk full  "), "disk full");
    let exact = "x".repeat(600);
    assert_eq!(sanitize_error_text(&exact), exact);
    let long = "x".repeat(601);
    let out = sanitize_error_text(&long);
    assert_eq!(out.chars().count(), 601);
    assert!(out.ends_with('…'));
}

#[test]
fn sanitize_truncation_is_char_boundary_safe() {
    let long = "é".repeat(700);
    let out = sanitize_error_text(&long);
    assert_eq!(out.chars().count(), 601);
    let long = "日本語".repeat(300);
    let _ = sanitize_error_text(&long);
}

#[test]
fn http_error_empty_body_uses_status_label() {
    assert_eq!(
        format_http_error_body(500, "Internal Server Error", ""),
        "Request failed (HTTP 500 Internal Server Error)"
    );
    assert_eq!(
        format_http_error_body(502, "", "   "),
        "Request failed (HTTP 502)"
    );
}

#[test]
fn http_error_html_body_points_at_the_daemon() {
    let m = format_http_error_body(502, "Bad Gateway", "<!doctype html><html>nginx</html>");
    assert!(
        m.contains("HTTP 502 Bad Gateway") && m.contains("zyvor-fabricd"),
        "{m}"
    );
    let m = format_http_error_body(503, "", "  <html><body>x</body></html>");
    assert!(
        m.contains("HTTP 503") && m.contains("HTML error page"),
        "{m}"
    );
}

#[test]
fn http_error_json_variants() {
    // code only
    assert_eq!(
        format_http_error_body(404, "Not Found", r#"{"error_code":"not_found"}"#),
        "The requested resource was not found"
    );
    // message that is just the code or just its label collapses to the label
    assert_eq!(
        format_http_error_body(403, "", r#"{"error":"forbidden","error_code":"forbidden"}"#),
        "You do not have permission for this action"
    );
    // message + unrelated code => both
    assert_eq!(
        format_http_error_body(
            500,
            "",
            r#"{"error":"pool xyz is busy","error_code":"operation_failed"}"#
        ),
        "pool xyz is busy (The operation failed on the server)"
    );
    // message already mentions the code words => message alone
    assert_eq!(
        format_http_error_body(
            404,
            "",
            r#"{"error":"vm not found: a1","error_code":"not_found"}"#
        ),
        "vm not found: a1"
    );
    // `message` is accepted when `error` is absent
    assert_eq!(
        format_http_error_body(400, "", r#"{"message":"bad cpu count"}"#),
        "bad cpu count"
    );
    // `error` wins over `message`
    assert_eq!(
        format_http_error_body(400, "", r#"{"error":"A","message":"B"}"#),
        "A"
    );
    // empty message and no code falls through to the raw JSON
    let m = format_http_error_body(400, "Bad Request", r#"{"error":""}"#);
    assert_eq!(m, r#"Request failed (HTTP 400 Bad Request): {"error":""}"#);
}

#[test]
fn http_error_non_json_plain_text() {
    assert_eq!(
        format_http_error_body(500, "ISE", "boom"),
        "Request failed (HTTP 500 ISE): boom"
    );
    // Valid JSON that is not an object falls back to plain handling.
    assert_eq!(
        format_http_error_body(500, "", "[1,2]"),
        "Request failed (HTTP 500): [1,2]"
    );
    assert_eq!(
        format_http_error_body(500, "", "null"),
        "Request failed (HTTP 500): null"
    );
}

#[test]
fn http_error_long_plain_body_is_cut() {
    let body = "y".repeat(5000);
    let m = format_http_error_body(500, "", &body);
    // sanitize_error_text truncates to 600 chars + ellipsis, which differs from raw.
    assert_eq!(m.chars().count(), 601);
    assert!(m.ends_with('…'));
}

#[test]
fn http_error_never_panics_on_multibyte_bodies() {
    for body in [
        "é".repeat(300),
        "日".repeat(300),
        "🦀".repeat(150),
        format!("{}é", "a".repeat(199)),
    ] {
        let _ = format_http_error_body(500, "", &body);
    }
}

#[test]
fn user_error_formatting() {
    assert_eq!(format_user_error(""), "Unknown error");
    assert_eq!(format_user_error("   "), "Unknown error");
    assert_eq!(format_user_error("disk full"), "disk full");
    // Bare code in parens with a short base collapses to the label.
    assert_eq!(
        format_user_error("Failed (not_found)"),
        "The requested resource was not found"
    );
    // A long base keeps the original message.
    assert_eq!(
        format_user_error("could not locate the requested virtual machine (not_found)"),
        "could not locate the requested virtual machine (not_found)"
    );
    assert!(!format_user_error("<html>x</html>").contains('<'));
}

#[test]
fn api_error_json_shape() {
    let v = api_error_json("not_found", "no such vm");
    assert_eq!(v["error"], "no such vm");
    assert_eq!(v["error_code"], "not_found");
    assert_eq!(v.as_object().unwrap().len(), 2);
    let v = api_error_json("x", String::from("owned"));
    assert_eq!(v["error"], "owned");
}
