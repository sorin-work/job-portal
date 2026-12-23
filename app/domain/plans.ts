import { hasHundredths } from './money.js'
import { monthOf, resetText } from './llm_usage.js'

/**
 * The plans companies can have, and the one place that says what a company may
 * do. Pages and controllers ask `allowance` in app/services/billing/allowance.ts
 * and show its answer; none of them looks at the name of a plan.
 */

/** What a plan counts. */
export const LIMITED = {
  open_adverts: 'Adverts open at the same time',
  interviews: 'Interviews sent out a month',
  talent_searches: 'Different searches in the talent pool a month',
} as const

export type Limited = keyof typeof LIMITED

export const LIMITED_KEYS = Object.keys(LIMITED) as Limited[]

/** Null is no limit. */
export type PlanLimits = Record<Limited, number | null>

export type Plan = {
  /** Stored with the companies, so it stays once it is used. */
  key: string
  name: string
  limits: PlanLimits
  /**
   * Its prices at the provider. The first one is sold; the others still count
   * for the companies that pay them. None for the free plan.
   */
  prices: string[]
}

export type Plans = {
  free: Plan
  /** From the smallest to the biggest. */
  paid: Plan[]
}

export const FREE = 'free'

type PlanFile = {
  free: { name: string; limits: PlanLimits }
  paid: Array<{ key: string; name: string; limits: PlanLimits; price: string | undefined }>
}

/** Checks config/plans.ts. A mistake there stops the app at the start. */
export function definePlans(file: PlanFile): Plans {
  const plans: Plans = {
    free: { ...file.free, key: FREE, prices: [] },
    paid: file.paid.map(({ price, ...plan }) => ({
      ...plan,
      prices: (price ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    })),
  }
  const all = [plans.free, ...plans.paid]
  for (const { key, limits } of all) {
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(key)) throw new Error(`"${key}" is no key for a plan.`)
    for (const what of LIMITED_KEYS) {
      const limit = limits[what]
      if (limit !== null && !(Number.isSafeInteger(limit) && limit >= 0)) {
        throw new Error(`The plan "${key}" needs a whole number or null for ${what}.`)
      }
    }
  }
  const twice = firstRepeated(all.map(({ key }) => key))
  if (twice) throw new Error(`There are two plans with the key "${twice}".`)
  const price = firstRepeated(all.flatMap(({ prices }) => prices))
  if (price) throw new Error(`The price ${price} is given twice.`)
  return plans
}

const firstRepeated = (list: string[]) => list.find((one, index) => list.indexOf(one) !== index)

export const planOfPrice = (plans: Plans, price: string | null) =>
  plans.paid.find(({ prices }) => price !== null && prices.includes(price)) ?? null

/* ---------------------------------------------------------- subscriptions */

/** As the provider sees a subscription. The words are Stripe's. */
export const SUBSCRIPTION_STATUSES = [
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  'past_due',
  'unpaid',
  'paused',
  'canceled',
] as const

export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number]

/** How long a plan goes on after a payment has failed. */
export const GRACE_DAYS = 14

const DAY = 24 * 60 * 60 * 1000

/** Somebody may still be charged for it, so there must not be a second one. */
export function isLive(status: SubscriptionStatus | null) {
  return status !== null && status !== 'canceled' && status !== 'incomplete_expired'
}

/** A payment is missing, and the provider is still trying or has given up. */
export function isUnpaid(status: SubscriptionStatus | null) {
  return status === 'past_due' || status === 'unpaid'
}

/**
 * - `none`: no subscription, or none that has begun
 * - `running`: paid for
 * - `grace`: a payment has failed and the plan goes on for a while
 * - `lapsed`: it was not paid in that time
 * - `paused`: the company pays nothing for a while
 */
export type Standing = 'none' | 'running' | 'grace' | 'lapsed' | 'paused'

export type Subscription = {
  status: SubscriptionStatus | null
  /** When we first heard that a payment is missing. */
  unpaidSince: Date | null
}

export function standingOf({ status, unpaidSince }: Subscription, now: Date): Standing {
  if (status === 'active' || status === 'trialing') return 'running'
  if (status === 'paused') return 'paused'
  if (!isUnpaid(status)) return 'none'
  return !unpaidSince || now < graceEnd(unpaidSince) ? 'grace' : 'lapsed'
}

export function graceEnd(unpaidSince: Date) {
  return new Date(unpaidSince.getTime() + GRACE_DAYS * DAY)
}

/** Whose limits count. A plan that is gone from the file gives nothing. */
export function planInForce(plans: Plans, key: string | null, standing: Standing): Plan {
  const pays = standing === 'running' || standing === 'grace'
  return (pays && plans.paid.find((plan) => plan.key === key)) || plans.free
}

const RANKS: SubscriptionStatus[] = [
  'canceled',
  'incomplete_expired',
  'incomplete',
  'paused',
  'unpaid',
  'past_due',
  'trialing',
  'active',
]

export type SubscriptionState = {
  id: string
  status: SubscriptionStatus
  price: string | null
  /** The end of the time that is paid for. */
  periodEndsAt: Date | null
  /** When it stops, once somebody has cancelled it. */
  endsAt: Date | null
  createdAt: Date
}

/**
 * The one that counts, when the provider knows several: ended ones stay in the
 * list, and somebody can have made a second one by hand.
 */
export function mainSubscription(list: SubscriptionState[], plans: Plans) {
  const size = ({ price }: SubscriptionState) => {
    const plan = planOfPrice(plans, price)
    return plan ? plans.paid.indexOf(plan) : -1
  }
  const [first] = [...list].sort(
    (a, b) =>
      RANKS.indexOf(b.status) - RANKS.indexOf(a.status) ||
      size(b) - size(a) ||
      b.createdAt.getTime() - a.createdAt.getTime() ||
      (a.id < b.id ? 1 : -1)
  )
  return first ?? null
}

/* ----------------------------------------------------------- the decision */

export type Allowance = {
  allowed: boolean
  used: number
  /** Null is no limit. */
  limit: number | null
  /** Why not, and what to do about it. For people. */
  why: string | null
}

export const NO_LIMIT: Allowance = Object.freeze({
  allowed: true,
  used: 0,
  limit: null,
  why: null,
})

/** Whether one more fits. What there is already is never the question. */
export function decide(question: {
  what: Limited
  used: number
  plans: Plans
  /** The key of the plan the company pays for, or paid for. */
  plan: string | null
  standing: Standing
  now: Date
}): Allowance {
  const { what, used, plans, standing, now } = question
  const plan = planInForce(plans, question.plan, standing)
  const limit = plan.limits[what]
  if (limit === null || used < limit) return { allowed: true, used, limit, why: null }

  const way =
    standing === 'lapsed'
      ? 'an owner can settle the payment under Company, Plan'
      : standing === 'paused'
        ? 'an owner can let the plan go on under Company, Plan'
        : hasMore(plans, plan, what)
          ? 'an owner can choose a bigger plan under Company, Plan'
          : null
  const why = [
    standing === 'lapsed'
      ? 'The payment for your plan is missing, so the free limits count.'
      : null,
    standing === 'paused' ? 'Your plan is paused, so the free limits count.' : null,
    ...REFUSALS[what]({ used, limit, way, again: resetText(monthOf(now)) }),
  ]
  return { allowed: false, used, limit, why: why.filter(Boolean).join(' ') }
}

/** Whether there is something to buy that allows more of it. */
function hasMore(plans: Plans, current: Plan, what: Limited) {
  const limit = current.limits[what]
  return plans.paid.some(
    ({ key, prices, limits }) =>
      key !== current.key &&
      prices.length > 0 &&
      limit !== null &&
      (limits[what] === null || limits[what] > limit)
  )
}

type Words = { used: number; limit: number; way: string | null; again: string }

const sentence = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}.`

const REFUSALS: Record<Limited, (words: Words) => Array<string | null>> = {
  open_adverts: ({ used, limit, way }) => {
    if (limit === 0) return ['Your company cannot have open adverts.', way && sentence(way)]
    const over = used - limit + 1
    const close = `Close ${over === 1 ? 'one' : over} to make room for this one`
    return [
      `Your company can have ${count(limit, 'open advert')} at a time and has ${used}.`,
      used > limit ? 'Those that are open stay open.' : null,
      way ? `${close}, or ${way}.` : `${close}.`,
    ]
  },
  interviews: ({ limit, way, again }) => [
    limit === 0
      ? 'Your company cannot send out interviews.'
      : `Your company can send out ${count(limit, 'interview')} a month, and this month's are used. More can go out from ${again}.`,
    way && sentence(way),
    limit === 0 ? null : 'Interviews that were sent out go on.',
  ],
  talent_searches: ({ limit, way, again }) => [
    limit === 0
      ? 'Your company cannot search in the talent pool.'
      : `Your company can make ${count(limit, 'different search', 'different searches')} a month in the talent pool, and this month's are used. There are new ones from ${again}.`,
    way && sentence(way),
    limit === 0 ? null : 'Searches you made this month still work.',
  ],
}

function count(number: number, one: string, many = `${one}s`) {
  return `${number.toLocaleString('en-US')} ${number === 1 ? one : many}`
}

/* ----------------------------------------------------------------- prices */

/** What the provider says about a price. */
export type PriceState = {
  /** In the smallest unit of the currency. */
  amount: number
  currency: string
  interval: 'day' | 'week' | 'month' | 'year'
  every: number
  /** Tax is added to it, or nobody said whether it is. */
  plusTax: boolean
}

/** "€49.00 a month plus tax", or null when we cannot say it for certain. */
export function priceText(price: PriceState | null): string | null {
  // Stripe counts some currencies in other units than the rest of the world.
  if (!price || !hasHundredths(price.currency) || ODD_CURRENCIES.includes(price.currency)) {
    return null
  }
  const amount = new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: price.currency,
  }).format(price.amount / 100)
  const time = price.every === 1 ? `a ${price.interval}` : `every ${price.every} ${price.interval}s`
  return `${amount} ${time}${price.plusTax ? ', tax may be added' : ''}`
}

const ODD_CURRENCIES = ['HUF', 'ISK', 'TWD', 'UGX']
