import type { ApplicationStatus } from '#models/application'

export const STAGES = ['new', 'reviewing', 'interview', 'offer', 'hired', 'rejected'] as const
export type Stage = (typeof STAGES)[number]

export const STAGE_LABELS: Record<ApplicationStatus, string> = {
  new: 'New',
  reviewing: 'Reviewing',
  interview: 'Interview',
  offer: 'Offer',
  hired: 'Hired',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
}

/**
 * Moves an employer may make. The open stages (new, reviewing, interview,
 * offer) move freely between each other, so a step can be skipped or taken
 * back. Hiring needs an offer first. Hired is final; a rejection can be
 * taken back to reviewing, for the times someone clicked the wrong button.
 * Withdrawn belongs to the candidate and nobody moves it.
 */
export function canMove(from: ApplicationStatus, to: ApplicationStatus): boolean {
  if (!(STAGES as readonly string[]).includes(to)) return false
  if (from === to) return false
  if (to === 'withdrawn' || from === 'withdrawn') return false
  if (from === 'hired') return false
  if (from === 'rejected') return to === 'reviewing'
  if (to === 'hired') return from === 'offer'
  return true
}

export function movesFrom(from: ApplicationStatus): Stage[] {
  return STAGES.filter((to) => canMove(from, to))
}

/**
 * The candidate gets an email when a decision is made or the next step
 * needs them. "Reviewing" is internal and stays quiet; so do moves back to
 * an earlier stage.
 */
export function notifiesCandidate(from: ApplicationStatus, to: ApplicationStatus): boolean {
  if (!['interview', 'offer', 'hired', 'rejected'].includes(to)) return false
  const order = STAGES.indexOf(to as Stage) - STAGES.indexOf(from as Stage)
  return to === 'rejected' || order > 0
}

export function isActive(status: ApplicationStatus) {
  return !['hired', 'rejected', 'withdrawn'].includes(status)
}
