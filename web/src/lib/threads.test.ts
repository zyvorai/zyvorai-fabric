// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import { describe, expect, it } from 'vitest'
import { filterThreads, sortThreads, threadTitle } from './threads'

const t = (id: string, over: object = {}) => ({ id, user_id: 'asha', agent: 'invoice-check', ...over })

describe('threads', () => {
  it('sorts by latest activity', () => {
    const out = sortThreads([t('a', { updated_at: '2026-01-01T00:00:00Z' }), t('b', { updated_at: '2026-02-01T00:00:00Z' }), t('c')])
    expect(out.map((x) => x.id)).toEqual(['b', 'a', 'c'])
  })
  it('names an unnamed thread after its agent', () => {
    expect(threadTitle(t('a'))).toBe('Conversation with invoice-check')
    expect(threadTitle(t('a', { title: '  Q1 totals ' }))).toBe('Q1 totals')
  })
  it('searches title, agent and owner', () => {
    const list = [t('a', { title: 'Q1 totals' }), t('b', { agent: 'pdf-brief', user_id: 'ravi' })]
    expect(filterThreads(list, 'q1').map((x) => x.id)).toEqual(['a'])
    expect(filterThreads(list, 'RAVI').map((x) => x.id)).toEqual(['b'])
    expect(filterThreads(list, '')).toHaveLength(2)
  })
})
