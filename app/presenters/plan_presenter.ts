import type Company from '#models/company'
import {
  LIMITED,
  LIMITED_KEYS,
  graceEnd,
  isLive,
  planInForce,
  standingOf,
  type PlanLimits,
} from '#domain/plans'
import { monthOf, resetText } from '#domain/llm_usage'
import { allowance } from '#services/billing/allowance'
import { accountOf } from '#services/billing/billing_service'
import { priceTextOf } from '#services/billing/prices'
import type { Billing } from '#services/billing/registry'

/** Everything on the page about the plan. No number of the provider is in it. */
export async function planPage(company: Company, inUse: Billing, { back }: { back: boolean }) {
  const { provider, plans } = inUse
  const now = new Date()
  const account = await accountOf(company.id, inUse)
  const standing = standingOf(
    { status: account?.status ?? null, unpaidSince: account?.unpaidSince?.toJSDate() ?? null },
    now
  )
  const live = isLive(account?.status ?? null)
  const bought = live ? plans.paid.find(({ key }) => key === account!.plan) : undefined
  const offered = plans.paid.filter(({ prices }) => prices.length > 0)

  return {
    provider: provider.label,
    test: provider.test,
    isHouse: company.isHouse,
    /** Whose limits count now. */
    plan: planInForce(plans, account?.plan ?? null, standing).name,
    /** What is paid for, when that is something else. */
    bought: bought?.name ?? null,
    standing,
    waiting:
      account?.status === 'incomplete' || (back && !live && Boolean(account?.checkoutId ?? false)),
    closing: Boolean(account?.closingAt),
    renewsAt: standing === 'running' ? (account!.periodEndsAt?.toISO() ?? null) : null,
    endsAt: live ? (account!.endsAt?.toISO() ?? null) : null,
    graceEndsAt: account?.unpaidSince
      ? graceEnd(account.unpaidSince.toJSDate()).toISOString()
      : null,
    canManage: Boolean(account?.customerId) && account!.status !== null && !account!.closingAt,
    mayBuy: !live && !company.isHouse,
    startsAgain: resetText(monthOf(now)),
    usage: await Promise.all(
      LIMITED_KEYS.map(async (what) => {
        const { used, limit, why } = await allowance(company.id, what)
        return { what, label: LIMITED[what], used, limit, why }
      })
    ),
    plans: await Promise.all(
      [plans.free, ...offered].map(async ({ key, name, limits, prices }) => ({
        key,
        name,
        limits: limitsText(limits),
        price: prices.length ? await priceTextOf(provider, prices[0]) : null,
        free: prices.length === 0,
      }))
    ),
  }
}

function limitsText(limits: PlanLimits) {
  return LIMITED_KEYS.map((what) => ({
    label: LIMITED[what],
    limit: limits[what] === null ? 'No limit' : limits[what].toLocaleString('en-US'),
  }))
}
