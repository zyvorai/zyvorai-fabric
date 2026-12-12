// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

import type { Rating } from '../api/agentGateway'

export const MAX_NOTE = 1000
export const MAX_CORRECTION = 2000

/**
 * Why the form cannot be sent yet, or null. (Whether a correction is also needed is `needsCorrection`'s job:
 * that only blocks saving the run as an eval case, not rating it.)
 */
export function feedbackProblem(
  rating: Rating | null,
  correction: string,
  note: string,
): string | null {
  if (!rating) return 'Choose a rating first.'
  if (note.trim().length > MAX_NOTE) return `The note is at most ${MAX_NOTE} characters.`
  if (correction.trim().length > MAX_CORRECTION) return `The correction is at most ${MAX_CORRECTION} characters.`
  return null
}

/** True when saving this run as an eval case would be refused for want of a correction. */
export function needsCorrection(rating: Rating | undefined, status: string, correction: string | undefined): boolean {
  return rating === 'down' && status === 'completed' && !(correction ?? '').trim()
}

/** The checks a saved run gets, in words, so the person knows what they are signing up for. */
export function savedChecksSummary(rating: Rating | undefined, status: string, correction: string | undefined): string[] {
  const out = ['The run must finish.']
  const text = (correction ?? '').trim()
  if (text) out.push(`The answer must contain “${text.length > 60 ? text.slice(0, 57) + '…' : text}”.`)
  else if (rating !== 'down' && status === 'completed') out.push('The run may cost at most twice what this one did.')
  return out
}
