import type { TeamMail } from '#domain/house'

/**
 * Who may do what in a company's team. This table is the only place that
 * knows what a role means: a page, a route or an email asks for a right, never
 * for the name of a role.
 */

export const TEAM_ROLES = ['owner', 'recruiter', 'hiring_manager', 'interviewer'] as const

export type TeamRole = (typeof TEAM_ROLES)[number]

/** For whoever chooses a role for a colleague. */
export const ROLE_LABELS: Record<TeamRole, string> = {
  owner: 'Owner',
  recruiter: 'Recruiter',
  hiring_manager: 'Hiring manager',
  interviewer: 'Interviewer',
}

export const ROLE_TEXT: Record<TeamRole, string> = {
  owner:
    'Everything: also the team, the company profile, sending offers, paying invoices, the AI models and the API.',
  recruiter:
    'All adverts and applicants, the talent pool, projects and contractors. Not the team, and no money is paid.',
  hiring_manager:
    'Everything about the adverts you give them, and nothing about the others. They cannot create adverts.',
  interviewer:
    'Only the applicants somebody gives them: the CV and what is needed for the conversation. No contact details, no pay, no other notes.',
}

/**
 * How far somebody sees: everything of the company, the adverts given to them
 * with their applicants, or only the applicants given to them. The queries
 * for it are in app/services/team_scope.ts.
 */
export type Reach = 'company' | 'adverts' | 'applicants'

export const ROLE_REACH: Record<TeamRole, Reach> = {
  owner: 'company',
  recruiter: 'company',
  hiring_manager: 'adverts',
  interviewer: 'applicants',
}

const EVERYBODY = TEAM_ROLES
const WHOLE_APPLICANTS = ['owner', 'recruiter', 'hiring_manager'] as const
const WHOLE_COMPANY = ['owner', 'recruiter'] as const
const OWNERS = ['owner'] as const

/** Every right with the roles that have it. What they reach with it is narrowed on top. */
const RIGHTS = {
  /** The dashboard, the company page and leaving. */
  'area.open': EVERYBODY,
  /** Who works here and who is invited. */
  'team.view': WHOLE_APPLICANTS,
  'team.manage': OWNERS,
  'company.update': OWNERS,

  'adverts.view': WHOLE_APPLICANTS,
  'adverts.create': WHOLE_COMPANY,
  /** The text, the questions and the interview of an advert, and publishing or closing it. */
  'adverts.edit': WHOLE_APPLICANTS,
  /** The code that shows the adverts on the company's own site. */
  'adverts.embed': WHOLE_COMPANY,
  /** Saying which hiring managers have an advert. */
  'adverts.assign': WHOLE_COMPANY,

  /** An applicant with what the conversation needs. */
  'applicants.view': EVERYBODY,
  /** Everything about an applicant, and lists, counts and files of them. */
  'applicants.whole': WHOLE_APPLICANTS,
  /** Notes and a rating of one's own. */
  'applicants.comment': EVERYBODY,
  /** Moving them, inviting them, scores, talks. */
  'applicants.decide': WHOLE_APPLICANTS,
  /** Giving an applicant to interviewers and taking them away. */
  'applicants.assign': WHOLE_APPLICANTS,

  /** Renaming, merging and deleting labels, which changes them on everybody's applicants. */
  'labels.manage': WHOLE_COMPANY,

  /** Reading offers and writing drafts. */
  'offers.draft': WHOLE_APPLICANTS,
  /** Sending, withdrawing and calling off: these bind the company. */
  'offers.send': OWNERS,
  'offers.templates': OWNERS,

  'pool.use': WHOLE_APPLICANTS,
  /** A project mixes people of several adverts and of the pool. */
  'projects.manage': WHOLE_COMPANY,

  'work.view': WHOLE_APPLICANTS,
  'work.approve': WHOLE_APPLICANTS,
  /** Starting and ending engagements, and the rates. */
  'work.manage': WHOLE_COMPANY,
  'invoices.issue': WHOLE_COMPANY,
  'invoices.manage': OWNERS,
  /** Rewards for referrals: a promise of money. */
  'rewards.manage': WHOLE_COMPANY,

  /** The numbers about hiring, and what the team did. */
  'reports.view': WHOLE_APPLICANTS,
  /** What the company pays for the site itself. */
  'plan.manage': OWNERS,
  'usage.manage': OWNERS,
  'integrations.manage': OWNERS,
} as const satisfies Record<string, readonly TeamRole[]>

export type TeamRight = keyof typeof RIGHTS

export const TEAM_RIGHTS = Object.keys(RIGHTS) as TeamRight[]

/** Rights over things that are not narrowed to an advert or an applicant. */
export const COMPANY_WIDE_RIGHTS: TeamRight[] = [
  'team.manage',
  'company.update',
  'adverts.create',
  'adverts.embed',
  'adverts.assign',
  'labels.manage',
  'offers.templates',
  'projects.manage',
  'work.manage',
  'invoices.issue',
  'invoices.manage',
  'rewards.manage',
  'plan.manage',
  'usage.manage',
  'integrations.manage',
]

/** A role or a right nobody has heard of may do nothing. */
export function roleMay(role: TeamRole, right: TeamRight): boolean {
  const roles: readonly TeamRole[] | undefined = Object.hasOwn(RIGHTS, right)
    ? RIGHTS[right]
    : undefined
  return roles?.includes(role) ?? false
}

/** Who deals with a mail to the team, by its topic in app/domain/house.ts. */
export const MAIL_RIGHTS: Record<TeamMail, TeamRight> = {
  applications: 'applicants.whole',
  interviews: 'applicants.whole',
  contacts: 'pool.use',
  work: 'work.approve',
  adverts: 'adverts.edit',
}
