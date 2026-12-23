/*
|--------------------------------------------------------------------------
| Plans that employers pay for
|--------------------------------------------------------------------------
|
| All of it answers 404 while BILLING_PROVIDER is unset, and then nobody has a
| limit. See docs/plans.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleBilling } from '#start/limits/billing'
import { billing } from '#services/billing/registry'

const BillingController = () => import('#controllers/employer/billing_controller')
const BillingMockController = () => import('#controllers/billing_mock_controller')
const BillingWebhookController = () => import('#controllers/webhooks/billing_controller')

// A configuration that cannot work stops the app here, not a payment later.
billing()

router
  .group(() => {
    router.get('/', [BillingController, 'show']).as('employer.billing')
    router.post('/checkout', [BillingController, 'checkout']).use(throttleBilling)
    router.post('/portal', [BillingController, 'portal']).use(throttleBilling)
  })
  .prefix('/employer/billing')
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])

router
  .group(() => {
    router.get('/:kind/:id', [BillingMockController, 'show'])
    router.post('/:kind/:id', [BillingMockController, 'store'])
  })
  .prefix('/billing/mock')
  .where('kind', /^(checkout|customer)$/)
  .use([middleware.noIndex(), middleware.auth()])

// Listed in config/shield.ts as a route without a CSRF token.
router.post('/webhooks/billing/:provider', [BillingWebhookController, 'handle'])
