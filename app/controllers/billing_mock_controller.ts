import type { HttpContext } from '@adonisjs/core/http'
import vine from '@vinejs/vine'
import BillingAccount from '#models/billing_account'
import { isLive, planOfPrice } from '#domain/plans'
import { seatOf } from '#services/company_people'
import MockBilling, { MOCK_BILLING_ACTIONS, type MockBillingAction } from '#services/billing/mock'
import { BILLING_PAGE } from '#services/billing/billing_service'
import { receiveBillingWebhook } from '#services/billing/events'
import { billing, type Billing } from '#services/billing/registry'
import type User from '#models/user'

const actionValidator = vine.compile(
  vine.object({
    action: vine.enum(Object.keys(MOCK_BILLING_ACTIONS) as MockBillingAction[]).optional(),
    /** Changes the plan instead. */
    plan: vine.string().maxLength(32).optional(),
  })
)

/** The "hosted pages" of the test provider. Not there with a real one. */
export default class BillingMockController {
  async show({ inertia, params, auth, response }: HttpContext) {
    const found = await find(auth.getUserOrFail(), params.kind, params.id)
    if (!found) return response.notFound()
    const { provider, plans, state, kind } = found
    return inertia.render('billing_mock', {
      kind,
      id: params.id,
      back: BILLING_PAGE,
      status: 'status' in state ? state.status : (found.subscription?.status ?? 'no plan'),
      plan: planOfPrice(plans, found.price)?.name ?? null,
      actions: provider
        .actionsFor(kind, state)
        .map((action) => ({ action, label: MOCK_BILLING_ACTIONS[action] })),
      others: othersOf(found).map(({ key, name }) => ({ key, name })),
    })
  }

  async store({ request, params, auth, response }: HttpContext) {
    const found = await find(auth.getUserOrFail(), params.kind, params.id)
    if (!found) return response.notFound()
    const { action, plan } = await request.validateUsing(actionValidator)
    const { provider, kind, state } = found
    const other = othersOf(found).find(({ key }) => key === plan)
    let event
    if (other) event = await provider.changePrice(params.id, other.prices[0])
    else if (action && provider.actionsFor(kind, state).includes(action)) {
      event = await provider.act(params.id, action)
    } else return response.redirect().back()
    await receiveBillingWebhook(provider, event.body, event.headers)
    const paid = action === 'pay' || action === 'pay_later'
    return response.redirect().toPath(paid ? `${BILLING_PAGE}?paid=1` : BILLING_PAGE)
  }
}

/** The mock provider, when it is in use and the page belongs to whoever asks. */
async function find(user: User, kind: string, id: string) {
  const inUse = billing()
  const provider = inUse?.provider
  if (!inUse || !(provider instanceof MockBilling)) return null
  const seat = await seatOf(user)
  if (!seat?.membership.may('plan.manage')) return null
  const account = await BillingAccount.query()
    .where({ provider: provider.name, company_id: seat.company.id })
    .where(kind === 'checkout' ? 'checkout_id' : 'customer_id', id)
    .first()
  if (!account) return null
  const { plans }: Billing = inUse
  if (kind === 'checkout') {
    const state = await provider.read('checkout', id)
    return { provider, plans, kind: 'checkout' as const, state, price: state.price }
  }
  const state = await provider.read('customer', id)
  const subscription = state.subscriptions.find(({ status }) => isLive(status))
  const price = subscription?.price ?? null
  return { provider, plans, kind: 'customer' as const, state, price, subscription }
}

function othersOf({
  kind,
  plans,
  price,
}: {
  kind: string
  plans: Billing['plans']
  price: string | null
}) {
  if (kind === 'checkout' || !price) return []
  return plans.paid.filter(({ prices }) => prices.length > 0 && !prices.includes(price))
}
