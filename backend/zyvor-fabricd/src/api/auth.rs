// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use security::{RequireAdmin, Role};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;

use crate::server::AppState;

/// Sliding-window limiter for failed login attempts, keyed by an opaque
/// string (the login handler uses `username|client-ip` and the client IP).
pub struct LoginRateLimiter {
    attempts: std::sync::Mutex<HashMap<String, Vec<std::time::Instant>>>,
    max_attempts: usize,
    window: std::time::Duration,
}

impl LoginRateLimiter {
    pub fn new(max_attempts: usize, window_secs: u64) -> Self {
        Self {
            attempts: std::sync::Mutex::new(HashMap::new()),
            max_attempts,
            window: std::time::Duration::from_secs(window_secs),
        }
    }

    /// Check if the given key is rate-limited. Returns true if blocked.
    pub fn is_limited(&self, key: &str) -> bool {
        self.retry_after(key).is_some()
    }

    /// When `key` is blocked, how long until it may try again (the moment the
    /// attempt that tips it over the limit leaves the window).
    pub fn retry_after(&self, key: &str) -> Option<std::time::Duration> {
        let mut attempts = self.attempts.lock().unwrap_or_else(|e| {
            tracing::warn!("Rate limiter mutex was poisoned, recovering");
            e.into_inner()
        });
        let now = std::time::Instant::now();

        let times = attempts.get_mut(key)?;
        times.retain(|t| now.duration_since(*t) < self.window);
        if times.len() >= self.max_attempts {
            let blocking = times[times.len() - self.max_attempts];
            Some(self.window.saturating_sub(now.duration_since(blocking)))
        } else {
            None
        }
    }

    /// Record a failed attempt for the given key.
    pub fn record_failure(&self, key: &str) {
        let mut attempts = self.attempts.lock().unwrap_or_else(|e| {
            tracing::warn!("Rate limiter mutex was poisoned, recovering");
            e.into_inner()
        });
        let now = std::time::Instant::now();

        // Periodic eviction: remove stale entries when map exceeds threshold
        if attempts.len() > 1_000 {
            attempts.retain(|_, times| {
                times.retain(|t| now.duration_since(*t) < self.window);
                !times.is_empty()
            });
        }

        let times = attempts.entry(key.to_string()).or_default();
        times.retain(|t| now.duration_since(*t) < self.window);
        times.push(now);
    }

    /// Clear attempts for a key (on successful login).
    pub fn clear(&self, key: &str) {
        let mut attempts = self.attempts.lock().unwrap_or_else(|e| {
            tracing::warn!("Rate limiter mutex was poisoned, recovering");
            e.into_inner()
        });
        attempts.remove(key);
    }
}

/// Per-(username, client IP) login rate limiter: 5 failed attempts per pair per
/// 5 minutes. Keying on the username alone would let anyone lock the real user
/// out by failing logins for that name from anywhere, so the client IP is part
/// of the key; a correct password from a different address is unaffected.
static LOGIN_LIMITER: std::sync::LazyLock<LoginRateLimiter> =
    std::sync::LazyLock::new(|| LoginRateLimiter::new(5, 300));

/// Per-client-IP login rate limiter: 50 failed attempts across all usernames
/// per 5 minutes (stops one address spraying many usernames). Not global, so
/// one noisy client cannot lock every user out.
static GLOBAL_LOGIN_LIMITER: std::sync::LazyLock<LoginRateLimiter> =
    std::sync::LazyLock::new(|| LoginRateLimiter::new(50, 300));

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub username: String,
    pub password: String,
    pub totp_code: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct LoginResponse {
    pub token: String,
    pub user_id: String,
    pub role: String,
    pub username: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tenant: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct MeResponse {
    pub id: String,
    pub username: String,
    pub role: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tenant: Option<String>,
}

/// The peer address of the TCP connection. `X-Forwarded-For` is deliberately
/// not consulted: it is client-controlled, so trusting it would let an attacker
/// rotate it to dodge the lockout. Behind a reverse proxy every client shares
/// the proxy's address, which only makes the limiter stricter, never weaker.
pub struct ClientIp(pub String);

impl<S: Send + Sync> axum::extract::FromRequestParts<S> for ClientIp {
    type Rejection = std::convert::Infallible;
    async fn from_request_parts(
        parts: &mut axum::http::request::Parts,
        _state: &S,
    ) -> Result<Self, Self::Rejection> {
        let ip = parts
            .extensions
            .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
            .map(|c| c.0.ip().to_string())
            .unwrap_or_else(|| "unknown".to_string());
        Ok(ClientIp(ip))
    }
}

fn rate_limited_response(retry: std::time::Duration) -> axum::response::Response {
    let secs = retry.as_secs_f64().ceil().max(1.0) as u64;
    let mut resp = crate::api_error::json_error(
        StatusCode::TOO_MANY_REQUESTS,
        "Too many login attempts, try again later",
    )
    .into_response();
    resp.headers_mut().insert(
        axum::http::header::RETRY_AFTER,
        axum::http::HeaderValue::from(secs),
    );
    resp
}

pub async fn login(
    State(state): State<Arc<AppState>>,
    ClientIp(ip): ClientIp,
    Json(req): Json<LoginRequest>,
) -> axum::response::Response {
    // Rate-limit before doing any work (and before touching the credential
    // store). Failures are recorded by `login_inner` under the same keys.
    let user_key = format!("{}|{}", req.username, ip);
    if let Some(retry) = LOGIN_LIMITER.retry_after(&user_key) {
        tracing::warn!("Login rate limited for user '{}' from {}", req.username, ip);
        return rate_limited_response(retry);
    }
    if let Some(retry) = GLOBAL_LOGIN_LIMITER.retry_after(&ip) {
        tracing::warn!("Login rate limit exceeded for client {}", ip);
        return rate_limited_response(retry);
    }
    match login_inner(state, req, &user_key, &ip).await {
        Ok(r) => r.into_response(),
        Err(e) => e.into_response(),
    }
}

async fn login_inner(
    state: Arc<AppState>,
    req: LoginRequest,
    user_key: &str,
    ip: &str,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    tracing::debug!("auth::{}", stringify!(login));

    // Validate username format
    if req.username.is_empty()
        || req.username.len() > 64
        || !req
            .username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return Err(crate::api_error::json_error(
            StatusCode::BAD_REQUEST,
            "Invalid username format",
        ));
    }

    let jwt_config = state.jwt_config.as_ref().ok_or_else(|| {
        crate::api_error::json_error(
            StatusCode::SERVICE_UNAVAILABLE,
            "Authentication is disabled on this server (auth.enabled = false); login is not available. \
             All requests are treated as an anonymous, read-only viewer.",
        )
    })?;

    enum AuthSource {
        Database {
            user_id: String,
            role: security::Role,
            tenant: Option<String>,
        },
        Pam,
    }

    let auth_source = if let Some(ref user_db) = state.user_db {
        if let Ok(Some(db_user)) = user_db.get_by_username(&req.username) {
            let password_ok = db_user.verify_password(&req.password).map_err(|_| {
                crate::api_error::json_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Internal server error",
                )
            })?;
            if !password_ok {
                LOGIN_LIMITER.record_failure(user_key);
                GLOBAL_LOGIN_LIMITER.record_failure(ip);
                return Err(crate::api_error::json_error(
                    StatusCode::UNAUTHORIZED,
                    "Invalid credentials",
                ));
            }

            let totp_enabled = user_db.is_totp_enabled(&db_user.id).unwrap_or(false);
            if totp_enabled {
                match &req.totp_code {
                    None => {
                        return Err(crate::api_error::json_error_extras(
                            StatusCode::FORBIDDEN,
                            "unauthorized",
                            "2FA code required",
                            serde_json::json!({ "requires_2fa": true }),
                        ));
                    }
                    Some(code) => {
                        let secret = user_db.get_totp_secret(&db_user.id).map_err(|_| {
                            crate::api_error::json_error(
                                StatusCode::INTERNAL_SERVER_ERROR,
                                "Internal server error",
                            )
                        })?;
                        if let Some(secret) = secret {
                            let valid =
                                security::totp::verify_code(&secret, code).map_err(|_| {
                                    crate::api_error::json_error(
                                        StatusCode::INTERNAL_SERVER_ERROR,
                                        "Internal server error",
                                    )
                                })?;
                            if !valid {
                                return Err(crate::api_error::json_error(
                                    StatusCode::UNAUTHORIZED,
                                    "Invalid 2FA code",
                                ));
                            }
                        }
                    }
                }
            }

            AuthSource::Database {
                user_id: db_user.id,
                role: db_user.role,
                tenant: db_user.tenant,
            }
        } else {
            let pam_result = tokio::task::spawn_blocking({
                let username = req.username.clone();
                let password = req.password.clone();
                move || security::pam_auth::authenticate(&username, &password)
            })
            .await
            .map_err(|_| {
                crate::api_error::json_error(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Internal server error",
                )
            })?;

            if pam_result.is_err() {
                tracing::warn!("PAM authentication failed for '{}'", req.username);
                LOGIN_LIMITER.record_failure(user_key);
                GLOBAL_LOGIN_LIMITER.record_failure(ip);
                return Err(crate::api_error::json_error(
                    StatusCode::UNAUTHORIZED,
                    "Invalid credentials",
                ));
            }

            AuthSource::Pam
        }
    } else {
        let pam_result = tokio::task::spawn_blocking({
            let username = req.username.clone();
            let password = req.password.clone();
            move || security::pam_auth::authenticate(&username, &password)
        })
        .await
        .map_err(|_| {
            crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
        })?;

        if pam_result.is_err() {
            tracing::warn!("PAM authentication failed for '{}'", req.username);
            LOGIN_LIMITER.record_failure(user_key);
            GLOBAL_LOGIN_LIMITER.record_failure(ip);
            return Err(crate::api_error::json_error(
                StatusCode::UNAUTHORIZED,
                "Invalid credentials",
            ));
        }

        AuthSource::Pam
    };

    LOGIN_LIMITER.clear(user_key);

    // PAM users with 2FA configured in the local DB still require TOTP.
    if matches!(auth_source, AuthSource::Pam) {
        if let Some(ref user_db) = state.user_db {
            if let Ok(Some(db_user)) = user_db.get_by_username(&req.username) {
                let totp_enabled = user_db.is_totp_enabled(&db_user.id).unwrap_or(false);
                if totp_enabled {
                    match &req.totp_code {
                        None => {
                            return Err(crate::api_error::json_error_extras(
                                StatusCode::FORBIDDEN,
                                "unauthorized",
                                "2FA code required",
                                serde_json::json!({ "requires_2fa": true }),
                            ));
                        }
                        Some(code) => {
                            let secret = user_db.get_totp_secret(&db_user.id).map_err(|_| {
                                crate::api_error::json_error(
                                    StatusCode::INTERNAL_SERVER_ERROR,
                                    "Internal server error",
                                )
                            })?;
                            if let Some(secret) = secret {
                                let valid =
                                    security::totp::verify_code(&secret, code).map_err(|_| {
                                        crate::api_error::json_error(
                                            StatusCode::INTERNAL_SERVER_ERROR,
                                            "Internal server error",
                                        )
                                    })?;
                                if !valid {
                                    return Err(crate::api_error::json_error(
                                        StatusCode::UNAUTHORIZED,
                                        "Invalid 2FA code",
                                    ));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let (user_id, role, tenant) = match auth_source {
        AuthSource::Database {
            user_id,
            role,
            tenant,
        } => (user_id, role, tenant),
        AuthSource::Pam => {
            let role = if req.username == "root" || is_admin_user(&req.username).await {
                security::Role::Admin
            } else {
                security::Role::User
            };
            (req.username.clone(), role, None)
        }
    };

    let token = jwt_config
        .generate_token_with_tenant(&user_id, role.clone(), tenant.clone())
        .map_err(|_| {
            crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
        })?;

    let role_str = match role {
        security::Role::Admin => "admin",
        security::Role::User => "user",
        security::Role::Viewer => "viewer",
    }
    .to_string();

    Ok(Json(LoginResponse {
        token,
        user_id: user_id.clone(),
        role: role_str,
        username: req.username,
        tenant,
    }))
}

/// Check if a user belongs to an admin group (wheel, sudo, or adm).
async fn is_admin_user(username: &str) -> bool {
    let allow = [username];
    if allow.contains(&username) {
        if !input_guard::is_safe_argv(username) {
            return false;
        }
        if let Ok(output) = tokio::process::Command::new("id")
            .arg("-Gn")
            .arg(username)
            .output()
            .await
        {
            if let Ok(groups) = String::from_utf8(output.stdout) {
                return groups
                    .split_whitespace()
                    .any(|g| g == "wheel" || g == "sudo" || g == "adm");
            }
        }
        false
    } else {
        false
    }
}

pub async fn me(
    State(state): State<Arc<AppState>>,
    req: axum::extract::Request,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    tracing::debug!("auth::{}", stringify!(me));
    let claims = req
        .extensions()
        .get::<security::Claims>()
        .ok_or_else(|| {
            crate::api_error::json_error(StatusCode::UNAUTHORIZED, "Authentication required")
        })?
        .clone();

    let role_str = match claims.role {
        security::Role::Admin => "admin",
        security::Role::User => "user",
        security::Role::Viewer => "viewer",
    }
    .to_string();

    if let Some(ref user_db) = state.user_db {
        if let Ok(Some(user)) = user_db.get_by_id(&claims.sub) {
            let role_str = match user.role {
                security::Role::Admin => "admin",
                security::Role::User => "user",
                security::Role::Viewer => "viewer",
            }
            .to_string();
            return Ok(Json(MeResponse {
                id: user.id,
                username: user.username,
                role: role_str,
                tenant: user.tenant.or(claims.tenant.clone()),
            }));
        }

        if let Ok(Some(user)) = user_db.get_by_username(&claims.sub) {
            let role_str = match user.role {
                security::Role::Admin => "admin",
                security::Role::User => "user",
                security::Role::Viewer => "viewer",
            }
            .to_string();
            return Ok(Json(MeResponse {
                id: user.id,
                username: user.username,
                role: role_str,
                tenant: user.tenant.or(claims.tenant.clone()),
            }));
        }
    }

    // PAM-authenticated system user (JWT sub is the Linux username).
    Ok(Json(MeResponse {
        id: claims.sub.clone(),
        username: claims.sub,
        role: role_str,
        tenant: claims.tenant,
    }))
}

// ============================================================================
// 2FA / TOTP endpoints
// ============================================================================

#[derive(Debug, Serialize)]
pub struct TotpSetupResponse {
    pub secret: String,
    pub otpauth_url: String,
}

#[derive(Debug, Deserialize)]
pub struct TotpVerifyRequest {
    pub code: String,
}

/// POST /api/auth/2fa/setup - Generate a TOTP secret for the authenticated user.
pub async fn setup_2fa(
    State(state): State<Arc<AppState>>,
    req: axum::extract::Request,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let claims = req
        .extensions()
        .get::<security::Claims>()
        .ok_or_else(|| {
            crate::api_error::json_error(StatusCode::UNAUTHORIZED, "Authentication required")
        })?
        .clone();

    let user_db = state.user_db.as_ref().ok_or_else(|| {
        crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Auth not configured")
    })?;

    // Check if already enabled
    let already_enabled = user_db.is_totp_enabled(&claims.sub).map_err(|_| {
        crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
    })?;
    if already_enabled {
        return Err(crate::api_error::json_error(
            StatusCode::CONFLICT,
            "2FA is already enabled",
        ));
    }

    let (secret, otpauth_url) = security::totp::generate_secret(&claims.sub, "zyvor-fabricd")
        .map_err(|_| {
            crate::api_error::json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Failed to generate TOTP secret",
            )
        })?;

    // Store the secret (but don't enable yet until verified)
    user_db.enable_totp(&claims.sub, &secret).map_err(|_| {
        crate::api_error::json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to save TOTP secret",
        )
    })?;

    Ok(Json(TotpSetupResponse {
        secret,
        otpauth_url,
    }))
}

/// POST /api/auth/2fa/verify - Verify a TOTP code (used during setup confirmation).
pub async fn verify_2fa(
    State(state): State<Arc<AppState>>,
    req: axum::extract::Request,
    // We need to extract the body manually since we already consumed extensions
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let claims = req
        .extensions()
        .get::<security::Claims>()
        .ok_or_else(|| {
            crate::api_error::json_error(StatusCode::UNAUTHORIZED, "Authentication required")
        })?
        .clone();

    let body = axum::body::to_bytes(req.into_body(), 1024)
        .await
        .map_err(|_| {
            crate::api_error::json_error(StatusCode::BAD_REQUEST, "Invalid request body")
        })?;
    let verify_req: TotpVerifyRequest = serde_json::from_slice(&body)
        .map_err(|_| crate::api_error::json_error(StatusCode::BAD_REQUEST, "Invalid JSON"))?;

    let user_db = state.user_db.as_ref().ok_or_else(|| {
        crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Auth not configured")
    })?;

    let secret = user_db
        .get_totp_secret(&claims.sub)
        .map_err(|_| {
            crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
        })?
        .ok_or_else(|| crate::api_error::json_error(StatusCode::NOT_FOUND, "2FA not set up"))?;

    let valid = security::totp::verify_code(&secret, &verify_req.code).map_err(|_| {
        crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Verification failed")
    })?;

    if valid {
        Ok(Json(
            serde_json::json!({"verified": true, "message": "2FA is now active"}),
        ))
    } else {
        Err(crate::api_error::json_error(
            StatusCode::UNAUTHORIZED,
            "Invalid TOTP code",
        ))
    }
}

/// POST /api/auth/2fa/disable - Disable 2FA for the authenticated user.
pub async fn disable_2fa(
    State(state): State<Arc<AppState>>,
    req: axum::extract::Request,
) -> Result<impl IntoResponse, (StatusCode, Json<serde_json::Value>)> {
    let claims = req
        .extensions()
        .get::<security::Claims>()
        .ok_or_else(|| {
            crate::api_error::json_error(StatusCode::UNAUTHORIZED, "Authentication required")
        })?
        .clone();

    let user_db = state.user_db.as_ref().ok_or_else(|| {
        crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Auth not configured")
    })?;

    user_db.disable_totp(&claims.sub).map_err(|_| {
        crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Failed to disable 2FA")
    })?;

    Ok(Json(
        serde_json::json!({"message": "2FA disabled successfully"}),
    ))
}

// ============================================================================
// Auth DB user management (admin)
// ============================================================================

#[derive(Debug, Deserialize)]
pub struct CreateAuthUserRequest {
    pub username: String,
    pub password: String,
    /// `admin` | `user` | `viewer` (also accepts legacy `operator` → `user`).
    pub role: String,
    #[serde(default)]
    pub tenant: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AuthUserResponse {
    pub id: String,
    pub username: String,
    pub role: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tenant: Option<String>,
}

fn parse_auth_role(raw: &str) -> Result<Role, (StatusCode, Json<serde_json::Value>)> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "admin" => Ok(Role::Admin),
        "user" | "operator" => Ok(Role::User),
        "viewer" => Ok(Role::Viewer),
        _ => Err(crate::api_error::json_error(
            StatusCode::BAD_REQUEST,
            "Role must be admin, user, or viewer",
        )),
    }
}

/// POST /api/auth/users — create a login user in the SQLite auth DB (with optional tenant).
pub async fn create_auth_user(
    RequireAdmin(_claims): RequireAdmin,
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateAuthUserRequest>,
) -> Result<(StatusCode, Json<AuthUserResponse>), (StatusCode, Json<serde_json::Value>)> {
    if req.username.is_empty()
        || req.username.len() > 64
        || !req
            .username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return Err(crate::api_error::json_error(
            StatusCode::BAD_REQUEST,
            "Invalid username format",
        ));
    }
    if req.password.len() < 8 {
        return Err(crate::api_error::json_error(
            StatusCode::BAD_REQUEST,
            "Password must be at least 8 characters",
        ));
    }
    let role = parse_auth_role(&req.role)?;
    let tenant = req
        .tenant
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty());

    let user_db = state.user_db.as_ref().ok_or_else(|| {
        crate::api_error::json_error(StatusCode::SERVICE_UNAVAILABLE, "Auth DB not configured")
    })?;

    if user_db
        .get_by_username(&req.username)
        .map_err(|_| {
            crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Internal server error")
        })?
        .is_some()
    {
        return Err(crate::api_error::json_error(
            StatusCode::CONFLICT,
            "Username already exists",
        ));
    }

    let user = user_db
        .create_user(&req.username, &req.password, role.clone())
        .map_err(|e| {
            tracing::error!("create_auth_user: {e}");
            crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Failed to create user")
        })?;

    if let Some(ref t) = tenant {
        user_db.set_user_tenant(&user.id, Some(t)).map_err(|e| {
            tracing::error!("set_user_tenant: {e}");
            crate::api_error::json_error(StatusCode::INTERNAL_SERVER_ERROR, "Failed to set tenant")
        })?;
    }

    Ok((
        StatusCode::CREATED,
        Json(AuthUserResponse {
            id: user.id,
            username: user.username,
            role: match role {
                Role::Admin => "admin",
                Role::User => "user",
                Role::Viewer => "viewer",
            }
            .to_string(),
            tenant,
        }),
    ))
}

#[cfg(test)]
mod limiter_tests {
    use super::*;

    #[test]
    fn lockout_is_per_username_and_client_ip() {
        let l = LoginRateLimiter::new(5, 300);
        for _ in 0..5 {
            l.record_failure("admin|203.0.113.9");
        }
        assert!(l.is_limited("admin|203.0.113.9"));
        // The same user from another address (the real admin) is not locked out.
        assert!(!l.is_limited("admin|198.51.100.1"));
        // The attacker's address trying a different user is a separate pair.
        assert!(!l.is_limited("root|203.0.113.9"));
    }

    #[test]
    fn retry_after_counts_down_to_window_expiry() {
        let l = LoginRateLimiter::new(2, 300);
        assert!(l.retry_after("k").is_none());
        l.record_failure("k");
        assert!(l.retry_after("k").is_none());
        l.record_failure("k");
        let d = l.retry_after("k").expect("blocked");
        assert!(d.as_secs() > 295 && d.as_secs() <= 300, "{d:?}");
        l.clear("k");
        assert!(l.retry_after("k").is_none());
    }

    #[test]
    fn window_expiry_unblocks() {
        let l = LoginRateLimiter::new(1, 0);
        l.record_failure("k");
        assert!(!l.is_limited("k"));
    }

    #[test]
    fn rate_limited_response_has_retry_after_and_error_shape() {
        let r = rate_limited_response(std::time::Duration::from_millis(1200));
        assert_eq!(r.status(), StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(r.headers()[axum::http::header::RETRY_AFTER], "2");
    }
}
