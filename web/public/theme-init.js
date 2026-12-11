// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
//
// Applies the theme before first paint. Kept as an external file so the
// daemon's Content-Security-Policy can forbid inline scripts. The rules match
// src/lib/theme.ts: an explicit "light" or "dark" always wins; anything else
// (no choice yet, or "system") follows the operating system.
/* global localStorage, document, window */
(function () {
  try {
    var stored = null;
    try {
      stored = localStorage.getItem('zyvor-fabricd-theme');
    } catch (_e) {
      /* storage unavailable: follow the system */
    }
    var dark;
    if (stored === 'dark') dark = true;
    else if (stored === 'light') dark = false;
    else dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) document.documentElement.setAttribute('data-theme', 'dark');
  } catch (_e) {
    /* keep the light default */
  }
})();
