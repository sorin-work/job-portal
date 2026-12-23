/*
|--------------------------------------------------------------------------
| Invoices, payments and payouts
|--------------------------------------------------------------------------
|
| Invoices are always there. What needs a payment provider answers 404 while
| PAYMENTS_PROVIDER is unset. See docs/payments.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleInvoices, throttleProvider } from '#start/limits/payments'
import { paymentProvider, platformFee } from '#services/payments/registry'

const EmployerInvoicesController = () => import('#controllers/employer/invoices_controller')
const ContractorInvoicesController = () => import('#controllers/candidate/invoices_controller')
const AdminMoneyController = () => import('#controllers/admin/money_controller')
const PaymentsMockController = () => import('#controllers/payments_mock_controller')
const PaymentsWebhookController = () => import('#controllers/webhooks/payments_controller')

// A configuration that cannot work stops the app here, not a payment later.
paymentProvider()
platformFee()

const id = router.matchers.number()

router
  .group(() => {
    router.get('/', [EmployerInvoicesController, 'index']).as('employer.invoices')
    router.post('/', [EmployerInvoicesController, 'store']).use(throttleInvoices)
    router.put('/details', [EmployerInvoicesController, 'details'])
    router.get('/:id', [EmployerInvoicesController, 'show'])
    router.post('/:id/pay', [EmployerInvoicesController, 'pay']).use(throttleProvider)
    router.get('/:id/return', [EmployerInvoicesController, 'return']).use(throttleProvider)
    router.post('/:id/outside', [EmployerInvoicesController, 'paidOutside']).use(throttleInvoices)
    router.delete('/:id/outside', [EmployerInvoicesController, 'undoPaidOutside'])
    router.post('/:id/credit', [EmployerInvoicesController, 'credit']).use(throttleInvoices)
  })
  .prefix('/employer/work/invoices')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])

router
  .group(() => {
    router.get('/invoices', [ContractorInvoicesController, 'index']).as('work.invoices')
    router.post('/invoices', [ContractorInvoicesController, 'store']).use(throttleInvoices)
    router.put('/invoices/details', [ContractorInvoicesController, 'details'])
    router.get('/invoices/:id', [ContractorInvoicesController, 'show'])
    // The provider writes to this address, so it has to be the person's own.
    router
      .post('/payouts/setup', [ContractorInvoicesController, 'setUp'])
      .use([middleware.verified(), throttleProvider])
    router.get('/payouts/open', [ContractorInvoicesController, 'open']).use(throttleProvider)
    router.get('/payouts/return', [ContractorInvoicesController, 'return']).use(throttleProvider)
  })
  .prefix('/work')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth()])

router
  .group(() => {
    router.get('/', [AdminMoneyController, 'index']).as('admin.money')
    router.post('/invoices/:id/release', [AdminMoneyController, 'release'])
    router.post('/payouts/:id/retry', [AdminMoneyController, 'retry'])
  })
  .prefix('/admin/money')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])

router
  .group(() => {
    router.get('/:kind/:id', [PaymentsMockController, 'show'])
    router.post('/:kind/:id', [PaymentsMockController, 'store'])
  })
  .prefix('/payments/mock')
  .where('kind', /^(checkout|account)$/)
  .use([middleware.noIndex(), middleware.auth()])

// Listed in config/shield.ts as a route without a CSRF token.
router.post('/webhooks/payments/:provider', [PaymentsWebhookController, 'handle'])
