/**
 * Referrals: a personal link to an advert, and a reward from the company when
 * somebody who came through it is hired and stays. The app records this and
 * pays nothing.
 */

export const REWARD_AMOUNT = { min: 1, max: 100_000 } as const
export const STAY_DAYS = { min: 1, max: 365, default: 90 } as const

/** Open adverts one account can have a link for. Friends, not a mailing list. */
export const LINKS_PER_ACCOUNT = 30

export type RewardTerms = { amount: number; currency: string; stayDays: number }

/** "€500" */
export function formatReward({ amount, currency }: Pick<RewardTerms, 'amount' | 'currency'>) {
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(amount)
}

export function formatStay(days: number) {
  return days === 1 ? '1 day' : `${days} days`
}

/* -------------------------------------------------------------- the reward */

export const REFERRAL_STATUSES = ['applied', 'waiting', 'due', 'not_due', 'paid'] as const
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number]
/** The states with a reward to speak of: the person was hired. */
export type RewardStatus = Exclude<ReferralStatus, 'applied'>

export const REWARD_LABELS: Record<RewardStatus, string> = {
  waiting: 'Waiting',
  due: 'Due',
  not_due: 'Not due',
  paid: 'Paid',
}

/**
 * What a move of the application does to its referral. Only "hired" counts.
 * Taking that back takes the reward back as well, whatever was answered, and
 * being hired again starts the time again. What is paid stays paid. Null
 * means that nothing changes.
 */
export function afterMove(
  status: ReferralStatus,
  from: string,
  to: string
): 'applied' | 'waiting' | null {
  if (to === 'hired') return status === 'applied' ? 'waiting' : null
  if (from === 'hired') return status === 'applied' || status === 'paid' ? null : 'applied'
  return null
}

export type StayAnswer = 'stayed' | 'left'

/**
 * Why the company cannot give this answer now, or null. That somebody left can
 * be said at any time; that they stayed only when the time is over. A wrong
 * click can be corrected until the reward is paid.
 */
export function answerProblem(
  referral: { status: ReferralStatus; confirmFrom: Date | null },
  answer: StayAnswer,
  now: Date
): string | null {
  if (referral.status === 'applied') return 'This person is not marked as hired.'
  if (referral.status === 'paid') return 'This reward is marked as paid already.'
  if (answer === 'stayed' && !(referral.confirmFrom && referral.confirmFrom <= now)) {
    return 'The time is not over yet. You can confirm this when it is.'
  }
  return null
}

/* ------------------------------------------------------ who gets no credit */

/**
 * own: the link belongs to the applicant, as far as we can tell.
 * known: the company had been in touch with the applicant before.
 * unusable: the link has no owner any more, or one who works for the company.
 */
export type ReferralProblem = 'own' | 'known' | 'unusable'

/**
 * The mailbox an address belongs to: without "+something", and for Gmail
 * without dots. Two accounts with the same one are the same person.
 */
export function mailbox(email: string) {
  const [name, host = ''] = email.trim().toLowerCase().split('@')
  const domain = host === 'googlemail.com' ? 'gmail.com' : host
  const plain = name.split('+')[0]
  return `${domain === 'gmail.com' ? plain.replaceAll('.', '') : plain}@${domain}`
}

/** The end of a number, because "+31 6 …" and "06 …" are the same phone. */
function phoneKey(phone: string | null) {
  const digits = (phone ?? '').replace(/\D/g, '')
  return digits.length >= 9 ? digits.slice(-9) : null
}

/**
 * Whether two accounts look like one person. It compares what both typed into
 * their own accounts and nothing else: no addresses of computers, no cookies.
 */
export function looksLikeOnePerson(
  a: { email: string; phone: string | null },
  b: { email: string; phone: string | null }
) {
  const phone = phoneKey(a.phone)
  return mailbox(a.email) === mailbox(b.email) || (phone !== null && phone === phoneKey(b.phone))
}

/* --------------------------------------------------- links that were opened */

/**
 * The links somebody opened are remembered in a signed cookie in their own
 * browser and nowhere else. The first link to an advert counts.
 */
export const VISIT_DAYS = 30
export const VISITS_KEPT = 10

/** `at` is in seconds. */
export type Visit = { job: number; code: string; at: number }

const DAY = 24 * 60 * 60

/** What is in the cookie and still counts, the oldest first. */
export function readVisits(value: unknown, now: Date): Visit[] {
  if (!Array.isArray(value)) return []
  const seconds = now.getTime() / 1000
  return value.filter(
    (visit): visit is Visit =>
      !!visit &&
      Number.isInteger(visit.job) &&
      typeof visit.code === 'string' &&
      Number.isInteger(visit.at) &&
      visit.at > seconds - VISIT_DAYS * DAY
  )
}

export function visitTo(visits: Visit[], job: number) {
  return visits.find((visit) => visit.job === job) ?? null
}

/** Takes the place of an earlier visit to the same advert; ask `visitTo` first. */
export function addVisit(visits: Visit[], job: number, code: string, now: Date): Visit[] {
  const others = dropVisit(visits, job)
  return [...others, { job, code, at: Math.floor(now.getTime() / 1000) }].slice(-VISITS_KEPT)
}

export function dropVisit(visits: Visit[], job: number): Visit[] {
  return visits.filter((visit) => visit.job !== job)
}

/** For how long the cookie is needed: until its newest visit is too old. */
export function secondsToKeep(visits: Visit[], now: Date) {
  const newest = Math.max(0, ...visits.map((visit) => visit.at))
  return Math.max(0, Math.ceil(newest + VISIT_DAYS * DAY - now.getTime() / 1000))
}
