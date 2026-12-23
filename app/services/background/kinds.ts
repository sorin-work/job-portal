import type { JobDefinition } from '#services/background/queue'

/** Every kind of job there is. The name is stored, so it stays once it is used. */
export type JobKind =
  | 'mail'
  | 'billing_close'
  | 'billing_event'
  | 'case_suggestions'
  | 'case_suggestions_own'
  | 'cv_import'
  | 'github_import'
  | 'payment_event'
  | 'payout'
  | 'scoring'
  | 'scoring_own'
  | 'vectors'
  | 'webhook'

/**
 * Where the kinds are defined. Loaded by the worker and not at the top, because
 * the services in turn add jobs.
 */
const KINDS: Record<JobKind, () => Promise<JobDefinition>> = {
  mail: () => import('#services/mail_queue').then((file) => file.mailJob),
  cv_import: () => import('#services/cv_import_service').then((file) => file.cvImportJob),
  github_import: () =>
    import('#services/github_import_service').then((file) => file.githubImportJob),
  scoring: () => import('#services/scorecard_service').then((file) => file.scoringJob),
  vectors: () => import('#services/meaning/builder').then((file) => file.vectorsJob),
  scoring_own: () => import('#services/scorecard_service').then((file) => file.ownScoringJob),
  case_suggestions: () => import('#services/case_reading').then((file) => file.caseSuggestionJob),
  case_suggestions_own: () =>
    import('#services/case_reading').then((file) => file.ownCaseSuggestionJob),
  webhook: () => import('#services/webhook_service').then((file) => file.webhookJob),
  payment_event: () => import('#services/payments/events').then((file) => file.paymentEventJob),
  billing_event: () => import('#services/billing/events').then((file) => file.billingEventJob),
  billing_close: () =>
    import('#services/billing/billing_service').then((file) => file.billingCloseJob),
  payout: () => import('#services/payments/payout_queue').then((file) => file.payoutJob),
}

export async function loadKinds(): Promise<JobDefinition[]> {
  return Promise.all(Object.values(KINDS).map((load) => load()))
}
