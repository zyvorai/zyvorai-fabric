// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { restoreSession } from './restoreSession'
import { getToken } from '../api/client'

vi.mock('../api/client', () => ({ getToken: vi.fn() }))

describe('restoreSession', () => {
  beforeEach(() => vi.mocked(getToken).mockReturnValue('tok'))

  it('retries a transient failure while the token is still stored', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('502')).mockResolvedValue('me')
    await expect(restoreSession(load, [0, 0])).resolves.toBe('me')
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('stops at once when the token was rejected', async () => {
    vi.mocked(getToken).mockReturnValue(null)
    const load = vi.fn().mockRejectedValue(new Error('401'))
    await expect(restoreSession(load, [0, 0])).rejects.toThrow('401')
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('gives up after the last delay', async () => {
    const load = vi.fn().mockRejectedValue(new Error('down'))
    await expect(restoreSession(load, [0, 0])).rejects.toThrow('down')
    expect(load).toHaveBeenCalledTimes(3)
  })
})
