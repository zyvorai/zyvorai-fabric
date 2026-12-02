// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
//
// Applies the stored theme before first paint. Kept as an external file so the
// daemon's Content-Security-Policy can forbid inline scripts.
/* global localStorage, document */
(function () {
  try {
    var stored = localStorage.getItem('zyvor-fabricd-theme');
    // Dark is the default for a first visit; a stored choice (either way) always wins.
    var dark = stored ? stored === 'dark' : true;
    if (dark) document.documentElement.setAttribute('data-theme', 'dark');
  } catch (_e) {
    /* storage unavailable: keep the default theme */
  }
})();
