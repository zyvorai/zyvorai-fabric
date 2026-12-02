// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Edge cases for the SSRF and argv guards beyond the inline unit tests:
//! address-range boundaries, scheme/userinfo/IPv6 handling, size limits.

use input_guard::*;

#[test]
fn argv_length_limit_is_4096_bytes() {
    assert!(is_safe_argv(&"a".repeat(4096)));
    assert!(!is_safe_argv(&"a".repeat(4097)));
}

#[test]
fn argv_rejects_shell_metacharacters_and_whitespace() {
    for bad in [
        "a b", "a;b", "a|b", "a&b", "a`b`", "$(id)", "a\nb", "a\tb", "a'b", "a\"b", "a>b", "a<b",
        "a*b", "a?b", "a\\b", "a!b", "a#b", "a{b}", "a(b)", "é", "a\u{0}",
    ] {
        assert!(!is_safe_argv(bad), "{bad:?} must be rejected");
    }
}

#[test]
fn argv_allows_the_documented_punctuation() {
    for good in [
        "a.b", "a_b", "a-b", "a:b", "a/b", "a@b", "a+b", "a,b", "a=b", "a%b", "a~b", "a[b]", "x-",
    ] {
        assert!(is_safe_argv(good), "{good:?} must be accepted");
    }
}

#[test]
fn argv_rejects_dotdot_anywhere_but_allows_single_dots() {
    assert!(!is_safe_argv(".."));
    assert!(!is_safe_argv("a/.."));
    assert!(!is_safe_argv("a..b"));
    assert!(is_safe_argv("."));
    assert!(is_safe_argv("a/./b"));
    assert!(is_safe_argv(".hidden"));
}

#[test]
fn component_rejects_separators_but_argv_allows_forward_slash() {
    assert!(is_safe_argv("a/b"));
    assert!(!is_safe_component("a/b"));
    assert!(!is_safe_component("/"));
    assert!(!is_safe_component("a\\b"));
    assert!(is_safe_component("vm-01.qcow2"));
    assert!(!is_safe_component(""));
    assert!(!is_safe_component("-rf"));
}

#[test]
fn command_args_allowlist_matches_is_safe_argv() {
    for v in ["ok", "-no", "a b", "", "../x"] {
        assert_eq!(COMMAND_ARGS.contains(v), is_safe_argv(v), "{v:?}");
    }
}

fn gate_vet(v: &str) -> Result<String, &'static str> {
    let s = vet!(v, "bad");
    Ok(s.to_string())
}
fn gate_component(v: &str) -> Result<String, &'static str> {
    let s = vet_component!(v, "bad");
    Ok(s.to_string())
}
fn gate_path(p: &std::path::Path) -> Result<std::path::PathBuf, &'static str> {
    Ok(vet_path!(p, "bad"))
}
fn gate_fs(p: &str) -> Result<usize, &'static str> {
    fs_checked!(p, "bad", |s| Ok(s.len()))
}

#[test]
fn vet_macros_accept_good_and_reject_bad_input() {
    assert_eq!(gate_vet("pool/ds").unwrap(), "pool/ds");
    assert!(gate_vet("-x").is_err());
    assert!(gate_vet("a/../b").is_err());
    assert!(gate_vet("").is_err());

    assert_eq!(gate_component("vm1").unwrap(), "vm1");
    assert!(gate_component("a/b").is_err());
    assert!(gate_component("a\\b").is_err());

    assert_eq!(
        gate_path(std::path::Path::new("/var/lib/x")).unwrap(),
        std::path::PathBuf::from("/var/lib/x")
    );
    assert!(gate_path(std::path::Path::new("/var/../etc")).is_err());
    assert!(gate_path(std::path::Path::new("/var/lib/a b")).is_err());

    assert_eq!(gate_fs("/ok/path").unwrap(), 8);
    assert!(gate_fs("/a/../b").is_err());
}

#[test]
fn outbound_url_requires_http_or_https() {
    assert!(is_safe_outbound_url("http://example.com/a"));
    assert!(is_safe_outbound_url("https://example.com:8443/a?b=c#d"));
    assert!(is_safe_outbound_url("  https://example.com/  "));
    for bad in [
        "ftp://example.com/",
        "file:///etc/passwd",
        "gopher://example.com/",
        "javascript:alert(1)",
        "example.com/path",
        "//example.com/",
        "HTTP://example.com/",
        "",
        "http://",
        "https:///path",
        "http://:80/",
    ] {
        assert!(!is_safe_outbound_url(bad), "{bad:?} must be rejected");
    }
}

#[test]
fn outbound_url_rejects_userinfo_backslash_nul_and_oversize() {
    assert!(!is_safe_outbound_url("http://user@example.com/"));
    assert!(!is_safe_outbound_url("http://example.com@127.0.0.1/"));
    assert!(!is_safe_outbound_url("http://example.com\\@127.0.0.1/"));
    assert!(!is_safe_outbound_url("http://example.com/\0"));
    let long_ok = format!("http://example.com/{}", "a".repeat(2048 - 19));
    assert_eq!(long_ok.len(), 2048);
    assert!(is_safe_outbound_url(&long_ok));
    assert!(!is_safe_outbound_url(&format!("{long_ok}a")));
}

#[test]
fn outbound_url_blocks_every_private_and_special_ipv4_range() {
    for ip in [
        "127.0.0.1",
        "127.255.255.254",
        "10.0.0.1",
        "10.255.255.255",
        "172.16.0.1",
        "172.31.255.255",
        "192.168.0.1",
        "169.254.169.254",
        "169.254.0.1",
        "0.0.0.0",
        "0.1.2.3",
        "255.255.255.255",
        "100.64.0.1",
        "100.127.255.255",
        "192.0.2.1",
        "198.51.100.1",
        "203.0.113.1",
    ] {
        assert!(
            !is_safe_outbound_url(&format!("http://{ip}/")),
            "{ip} must be blocked"
        );
    }
}

#[test]
fn outbound_url_allows_public_ipv4_just_outside_blocked_ranges() {
    for ip in [
        "8.8.8.8",
        "1.1.1.1",
        "172.15.255.255",
        "172.32.0.1",
        "100.63.255.255",
        "100.128.0.1",
        "11.0.0.1",
        "192.167.1.1",
    ] {
        assert!(
            is_safe_outbound_url(&format!("http://{ip}/")),
            "{ip} must be allowed"
        );
    }
}

#[test]
fn outbound_url_ipv6_ranges() {
    for ip in [
        "::1",
        "::",
        "fe80::1",
        "febf::1",
        "fc00::1",
        "fd12:3456::1",
        "2001:db8::1",
    ] {
        assert!(
            !is_safe_outbound_url(&format!("http://[{ip}]/")),
            "{ip} must be blocked"
        );
    }
    assert!(is_safe_outbound_url("http://[2606:4700:4700::1111]/"));
    assert!(is_safe_outbound_url("http://[2606:4700:4700::1111]:8080/x"));
    // Unterminated bracket.
    assert!(!is_safe_outbound_url("http://[::1/"));
}

#[test]
fn outbound_url_blocks_internal_names_case_insensitively() {
    for h in [
        "localhost",
        "LOCALHOST",
        "localhost.localdomain",
        "metadata.google.internal",
        "METADATA",
        "foo.localhost",
        "printer.local",
        "Host.LOCAL",
    ] {
        assert!(
            !is_safe_outbound_url(&format!("http://{h}/")),
            "{h} must be blocked"
        );
        assert!(
            !is_safe_outbound_url(&format!("https://{h}:8443/x")),
            "{h}:8443 must be blocked"
        );
    }
    assert!(is_safe_outbound_url("http://localhost.example.com/"));
    assert!(is_safe_outbound_url("http://notlocal.com/"));
}

#[test]
fn outbound_url_blocks_all_digit_hosts_that_resolvers_treat_as_ipv4() {
    // getaddrinfo treats these as 127.0.0.1 / 10.0.0.1.
    for h in ["2130706433", "127.1", "0177.0.0.1", "167772161"] {
        assert!(
            !is_safe_outbound_url(&format!("http://{h}/")),
            "{h} must be blocked"
        );
    }
}

#[test]
fn probe_url_allows_private_but_never_loopback_linklocal_or_metadata() {
    for ok in ["10.0.0.5", "172.16.4.4", "192.168.1.1", "100.64.0.1"] {
        assert!(is_safe_probe_url(&format!("http://{ok}:9095/h")), "{ok}");
    }
    for bad in [
        "127.0.0.1",
        "169.254.169.254",
        "0.0.0.0",
        "255.255.255.255",
        "192.0.2.7",
    ] {
        assert!(!is_safe_probe_url(&format!("http://{bad}:9095/h")), "{bad}");
    }
    assert!(is_safe_probe_url("http://[fd00::1]/"));
    assert!(!is_safe_probe_url("http://[::1]/"));
    assert!(!is_safe_probe_url("http://[fe80::1]/"));
    assert!(!is_safe_probe_url("http://metadata.google.internal/"));
}

#[test]
fn probe_host_rejects_malformed_hosts() {
    for bad in [
        "",
        "a..b",
        "a/b",
        "a\\b",
        "user@host",
        "host?x",
        "host#x",
        "a b",
        "a\tb",
        "a\0b",
    ] {
        assert!(!is_safe_probe_host(bad), "{bad:?}");
    }
    assert!(!is_safe_probe_host(&"a".repeat(254)));
    assert!(is_safe_probe_host(&format!("{}.example", "a".repeat(60))));
    assert!(is_safe_probe_host("node-1.fabric.example"));
    assert!(is_safe_probe_host("[fd00::1]"));
    assert!(!is_safe_probe_host("[::1]"));
    assert!(!is_safe_probe_host("1234"));
}

#[test]
fn sanitizers_return_input_or_empty() {
    assert_eq!(
        sanitize_outbound_url("https://example.com/x"),
        "https://example.com/x"
    );
    assert_eq!(sanitize_outbound_url("http://10.0.0.1/"), "");
    assert_eq!(sanitize_outbound_url("not a url"), "");
    assert_eq!(sanitize_probe_url("http://10.0.0.1/"), "http://10.0.0.1/");
    assert_eq!(sanitize_probe_url("http://127.0.0.1/"), "");
}

// --- Known bypass shapes -------------------------------------------------

#[test]
fn ipv4_mapped_ipv6_addresses_are_judged_by_the_embedded_ipv4() {
    for ip in [
        "::ffff:127.0.0.1",
        "::ffff:10.0.0.1",
        "::ffff:169.254.169.254",
        "::ffff:192.168.1.1",
    ] {
        assert!(
            !is_safe_outbound_url(&format!("http://[{ip}]/")),
            "{ip} must be blocked"
        );
    }
    for ip in ["::ffff:127.0.0.1", "::ffff:169.254.169.254"] {
        assert!(
            !is_safe_probe_url(&format!("http://[{ip}]/")),
            "{ip} must be blocked for probes"
        );
    }
    assert!(is_safe_outbound_url("http://[::ffff:8.8.8.8]/"));
}

#[test]
fn fully_qualified_trailing_dot_names_are_blocked_like_their_bare_form() {
    for h in [
        "localhost.",
        "metadata.google.internal.",
        "foo.localhost.",
        "printer.local.",
    ] {
        assert!(
            !is_safe_outbound_url(&format!("http://{h}/")),
            "{h} must be blocked"
        );
        assert!(
            !is_safe_probe_url(&format!("http://{h}/")),
            "{h} must be blocked for probes"
        );
    }
}
