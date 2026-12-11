// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

/** What the person chose: follow the operating system, or force light or dark. */
export type ThemePreference = 'system' | 'light' | 'dark'
/** What is actually painted. */
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'zyvor-fabricd-theme'

/** A stored value is trusted only if it is one of the three choices; anything else means "system". */
export function parsePreference(raw: string | null | undefined): ThemePreference {
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system'
}

export function resolveTheme(pref: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (pref === 'system') return systemPrefersDark ? 'dark' : 'light'
  return pref
}

/** Order used by the compact top-bar button: System, then Light, then Dark, then back. */
export function nextPreference(pref: ThemePreference): ThemePreference {
  if (pref === 'system') return 'light'
  if (pref === 'light') return 'dark'
  return 'system'
}

export const THEME_LABELS: Record<ThemePreference, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
}
