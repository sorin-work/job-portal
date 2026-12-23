import type { TeamRight } from '#domain/team_rights'

/**
 * The right that each route of the employer area needs: one line per route,
 * with the address as it stands in start/routes. The employer middleware asks
 * for it before the controller runs. A route that is missing here is refused to
 * everybody, and tests/functional/team_routes.spec.ts fails.
 *
 * The right says who may use a page at all. Which adverts and applicants they
 * find there is narrowed by app/services/team_scope.ts.
 */
export const EMPLOYER_ROUTES: Record<string, TeamRight> = {
  'GET /employer': 'area.open',
  'GET /employer/activity': 'reports.view',
  'GET /employer/hiring': 'reports.view',
  'GET /employer/hiring.csv': 'reports.view',

  // The company and its team
  'GET /employer/company': 'area.open',
  'PUT /employer/company': 'company.update',
  'POST /employer/company/leave': 'area.open',
  'POST /employer/company/invitations': 'team.manage',
  'DELETE /employer/company/invitations/:id': 'team.manage',
  'POST /employer/company/invitations/:id/resend': 'team.manage',
  'GET /employer/company/members/:id': 'team.manage',
  'DELETE /employer/company/members/:id': 'team.manage',
  'PUT /employer/company/members/:id/role': 'team.manage',

  // Adverts
  'GET /employer/jobs': 'adverts.view',
  'GET /employer/jobs/new': 'adverts.create',
  'POST /employer/jobs': 'adverts.create',
  'POST /employer/jobs/:id/duplicate': 'adverts.create',
  'POST /employer/jobs/preview': 'adverts.edit',
  'POST /employer/jobs/draft': 'adverts.edit',
  'POST /employer/jobs/check': 'adverts.edit',
  'GET /employer/jobs/:id/edit': 'adverts.edit',
  'PUT /employer/jobs/:id': 'adverts.edit',
  'POST /employer/jobs/:id/:action': 'adverts.edit',
  'DELETE /employer/jobs/:id': 'adverts.edit',
  'PUT /employer/jobs/:id/hiring-managers': 'adverts.assign',
  'GET /employer/jobs/:id/interview': 'adverts.edit',
  'PUT /employer/jobs/:id/interview': 'adverts.edit',
  'GET /employer/jobs/:id/interview/trial': 'adverts.edit',
  'POST /employer/jobs/:id/interview/trial': 'adverts.edit',
  'GET /employer/jobs/:id/exercise': 'adverts.edit',
  'PUT /employer/jobs/:id/exercise': 'adverts.edit',
  'GET /employer/jobs/:id/exercise/trial': 'adverts.edit',
  'POST /employer/jobs/:id/exercise/trial': 'adverts.edit',
  'GET /employer/jobs/:id/interview-kit': 'adverts.edit',
  'PUT /employer/jobs/:id/interview-kit': 'adverts.edit',
  'GET /employer/jobs/:id/video-questions': 'adverts.edit',
  'PUT /employer/jobs/:id/video-questions': 'adverts.edit',
  'GET /employer/embed': 'adverts.embed',

  // Applicants
  'GET /employer/jobs/:id/applicants': 'applicants.whole',
  'GET /employer/jobs/:id/applicants.csv': 'applicants.whole',
  'GET /employer/jobs/:id/shortlist': 'applicants.whole',
  'GET /employer/applications/:id': 'applicants.view',
  'PUT /employer/applications/:id/interviewers': 'applicants.assign',
  'POST /employer/applications/:id/status': 'applicants.decide',
  'POST /employer/applications/:id/notes': 'applicants.comment',
  'DELETE /employer/applications/:id/notes/:noteId': 'applicants.comment',
  'POST /employer/applications/:id/rating': 'applicants.comment',
  'POST /employer/applications/:id/interview': 'applicants.decide',
  'GET /employer/applications/:id/exercise': 'applicants.whole',
  'POST /employer/applications/:id/exercise': 'applicants.decide',
  'POST /employer/applications/:id/video-questions': 'applicants.decide',
  'POST /employer/applications/:id/rejection-draft': 'applicants.decide',
  'POST /employer/applications/:id/person': 'applicants.decide',
  'POST /employer/applications/:id/look-again': 'applicants.decide',
  'POST /employer/applications/:id/scorecard': 'applicants.decide',
  'POST /employer/applications/:id/scorecard/release': 'applicants.decide',
  'PUT /employer/applications/:id/scorecard/topics/:topic': 'applicants.decide',
  'DELETE /employer/applications/:id/scorecard/topics/:topic': 'applicants.decide',
  'POST /employer/applications/:id/general-interviews/:interview': 'applicants.decide',
  'PUT /employer/applications/:id/general-interviews/:interview/topics/:topic': 'applicants.decide',
  'DELETE /employer/applications/:id/general-interviews/:interview/topics/:topic':
    'applicants.decide',

  // Forms about talks. Interviewers write theirs and do not read the others'.
  'GET /employer/applications/:id/form': 'applicants.comment',
  'POST /employer/applications/:id/form': 'applicants.comment',
  'DELETE /employer/applications/:id/form': 'applicants.comment',
  'POST /employer/applications/:id/form/save': 'applicants.comment',
  'POST /employer/applications/:id/form/send': 'applicants.comment',
  'POST /employer/applications/:id/form/corrections': 'applicants.comment',
  'GET /employer/applications/:id/forms': 'applicants.whole',
  'GET /employer/applications/:id/forms.csv': 'applicants.whole',
  'POST /employer/applications/:id/forms/reading': 'applicants.whole',
  'DELETE /employer/applications/:id/forms/reading': 'applicants.whole',

  // Talks. Emails lead interviewers to the page; they get the one of the applicant.
  'GET /employer/applications/:id/talk': 'applicants.view',
  'POST /employer/applications/:id/talk': 'applicants.decide',
  'PUT /employer/talks/:id': 'applicants.decide',
  'POST /employer/talks/:id/times': 'applicants.decide',
  'DELETE /employer/talks/:id/times/:slotId': 'applicants.decide',
  'POST /employer/talks/:id/cancel': 'applicants.decide',

  // Offers
  'GET /employer/applications/:id/offer': 'offers.draft',
  'PUT /employer/applications/:id/offer': 'offers.draft',
  'GET /employer/offers/:id': 'offers.draft',
  'DELETE /employer/offers/:id': 'offers.draft',
  'GET /employer/offers/:id/print': 'offers.draft',
  'GET /employer/offers/:id/record': 'offers.draft',
  'POST /employer/offers/:id/send': 'offers.send',
  'POST /employer/offers/:id/withdraw': 'offers.send',
  'POST /employer/offers/:id/call-off': 'offers.send',
  'GET /employer/offer-templates': 'offers.draft',
  'POST /employer/offer-templates': 'offers.templates',
  'PUT /employer/offer-templates/:id': 'offers.templates',
  'DELETE /employer/offer-templates/:id': 'offers.templates',

  // The talent pool
  'GET /employer/talent': 'pool.use',
  'GET /employer/talent/:id': 'pool.use',
  'POST /employer/talent/:id/requests': 'pool.use',
  'GET /employer/contact-requests': 'pool.use',

  // Projects
  'GET /employer/projects': 'projects.manage',
  'GET /employer/projects/new': 'projects.manage',
  'POST /employer/projects': 'projects.manage',
  'GET /employer/projects/:id': 'projects.manage',
  'GET /employer/projects/:id/edit': 'projects.manage',
  'PUT /employer/projects/:id': 'projects.manage',
  'DELETE /employer/projects/:id': 'projects.manage',
  'POST /employer/projects/:id/copy': 'projects.manage',
  'POST /employer/projects/:id/close': 'projects.manage',
  'POST /employer/projects/:id/reopen': 'projects.manage',
  'GET /employer/projects/:id/people': 'projects.manage',
  'GET /employer/projects/:id/pool': 'projects.manage',
  'POST /employer/projects/:id/offers': 'projects.manage',
  'POST /employer/projects/:id/next': 'projects.manage',
  'POST /employer/projects/:id/take-out': 'projects.manage',
  'POST /employer/projects/:id/people/:personId/position': 'projects.manage',
  'GET /employer/projects/:id/start': 'projects.manage',
  'GET /employer/projects/:id/start/steps/new': 'projects.manage',
  'POST /employer/projects/:id/start/steps': 'projects.manage',
  'GET /employer/projects/:id/start/steps/:stepId/edit': 'projects.manage',
  'PUT /employer/projects/:id/start/steps/:stepId': 'projects.manage',
  'DELETE /employer/projects/:id/start/steps/:stepId': 'projects.manage',
  'POST /employer/projects/:id/start/steps/:stepId/move': 'projects.manage',
  'GET /employer/projects/:id/start/people/:personId': 'projects.manage',
  'POST /employer/projects/:id/start/people/:personId/steps/:stepId/tick': 'projects.manage',
  'POST /employer/projects/:id/start/people/:personId/steps/:stepId/waive': 'projects.manage',
  'GET /employer/projects/:id/start/documents/:documentId': 'projects.manage',
  'POST /employer/projects/:id/start/documents/:documentId/check': 'projects.manage',
  'GET /employer/projects/:id/start/agreements': 'projects.manage',
  'GET /employer/projects/:id/start/agreements/:agreementId': 'projects.manage',
  'GET /employer/projects/:id/start/agreements/:agreementId/record': 'projects.manage',

  // Contractors and their hours
  'GET /employer/work': 'work.view',
  'GET /employer/work/new': 'work.manage',
  'POST /employer/work': 'work.manage',
  'GET /employer/work/:id': 'work.view',
  'PUT /employer/work/:id': 'work.manage',
  'POST /employer/work/:id/rates': 'work.manage',
  'DELETE /employer/work/:id': 'work.manage',
  'GET /employer/work/weeks/:id': 'work.view',
  'POST /employer/work/weeks/:id/approve': 'work.approve',
  'POST /employer/work/weeks/:id/return': 'work.approve',
  'POST /employer/work/weeks/:id/correction': 'work.approve',

  // Invoices
  'GET /employer/work/invoices': 'invoices.issue',
  'POST /employer/work/invoices': 'invoices.issue',
  'GET /employer/work/invoices/:id': 'invoices.issue',
  'PUT /employer/work/invoices/details': 'invoices.manage',
  'POST /employer/work/invoices/:id/pay': 'invoices.manage',
  'GET /employer/work/invoices/:id/return': 'invoices.issue',
  'POST /employer/work/invoices/:id/outside': 'invoices.manage',
  'DELETE /employer/work/invoices/:id/outside': 'invoices.manage',
  'POST /employer/work/invoices/:id/credit': 'invoices.manage',

  // Rewards for referrals
  'GET /employer/jobs/:id/referral': 'rewards.manage',
  'PUT /employer/jobs/:id/referral': 'rewards.manage',
  'DELETE /employer/jobs/:id/referral': 'rewards.manage',
  'GET /employer/referrals': 'rewards.manage',
  'POST /employer/referrals/:id/answer': 'rewards.manage',
  'POST /employer/referrals/:id/paid': 'rewards.manage',

  // What the company pays for the site
  'GET /employer/billing': 'plan.manage',
  'POST /employer/billing/checkout': 'plan.manage',
  'POST /employer/billing/portal': 'plan.manage',

  // AI usage and the company's own model
  'GET /employer/usage': 'usage.manage',
  'PUT /employer/usage/connection': 'usage.manage',
  'DELETE /employer/usage/connection': 'usage.manage',
  'POST /employer/usage/connection/test': 'usage.manage',

  // Channels in Slack and Microsoft Teams
  'GET /employer/chat': 'integrations.manage',
  'POST /employer/chat': 'integrations.manage',
  'GET /employer/chat/:id': 'integrations.manage',
  'POST /employer/chat/:id': 'integrations.manage',
  'DELETE /employer/chat/:id': 'integrations.manage',
  'POST /employer/chat/:id/on': 'integrations.manage',
  'POST /employer/chat/:id/off': 'integrations.manage',
  'POST /employer/chat/:id/test': 'integrations.manage',

  // API tokens and webhooks
  'GET /employer/api': 'integrations.manage',
  'POST /employer/api/tokens': 'integrations.manage',
  'DELETE /employer/api/tokens/:id': 'integrations.manage',
  'POST /employer/api/webhooks': 'integrations.manage',
  'GET /employer/api/webhooks/:id': 'integrations.manage',
  'PUT /employer/api/webhooks/:id': 'integrations.manage',
  'DELETE /employer/api/webhooks/:id': 'integrations.manage',
  'POST /employer/api/webhooks/:id/on': 'integrations.manage',
  'POST /employer/api/webhooks/:id/off': 'integrations.manage',
  'POST /employer/api/webhooks/:id/secret': 'integrations.manage',
  'POST /employer/api/webhooks/:id/test': 'integrations.manage',
  'POST /employer/api/webhooks/:id/deliveries/:delivery/again': 'integrations.manage',
}

/** Null for a route without a line, which nobody may use. */
export function rightForRoute(method: string, pattern: string): TeamRight | null {
  // The router answers HEAD wherever it answers GET.
  const key = `${method === 'HEAD' ? 'GET' : method} ${pattern}`
  return Object.hasOwn(EMPLOYER_ROUTES, key) ? EMPLOYER_ROUTES[key] : null
}
