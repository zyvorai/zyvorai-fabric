// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { getToken } from '../api/client'

/** Waits between attempts to restore a stored session, in milliseconds. */
export const RESTORE_DELAYS_MS = [500, 1000, 2000, 4000]

/**
 * Load the signed-in user for a stored token, retrying failures that say nothing
 * about the token (daemon restarting, 502 from a proxy, network blip). The API
 * client clears the token on 401, which ends the retries at once.
 */
export async function restoreSession<T>(
  load: () => Promise<T>,
  delays: number[] = RESTORE_DELAYS_MS,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load()
    } catch (error) {
      if (!getToken() || attempt >= delays.length) throw error
      await new Promise((resolve) => setTimeout(resolve, delays[attempt]))
    }
  }
}
