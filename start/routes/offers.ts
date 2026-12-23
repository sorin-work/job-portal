/*
|--------------------------------------------------------------------------
| Offers
|--------------------------------------------------------------------------
|
| Written and sent by a company, answered by the candidate. The routes of the
| signing provider answer 404 while SIGNING_PROVIDER is unset. See
| docs/offers.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleOffers, throttleSigning } from '#start/limits/offers'
import { signingProvider } from '#services/signing/registry'

const OffersController = () => import('#controllers/employer/offers_controller')
const OfferTemplatesController = () => import('#controllers/employer/offer_templates_controller')
const CandidateOffersController = () => import('#controllers/candidate/offers_controller')
const SigningMockController = () => import('#controllers/candidate/signing_mock_controller')
const SigningWebhookController = () => import('#controllers/webhooks/signing_controller')

// A configuration that cannot work stops the app here, not a candidate later.
signingProvider()

const id = router.matchers.number()

router
  .group(() => {
    router.get('/applications/:id/offer', [OffersController, 'edit'])
    router.put('/applications/:id/offer', [OffersController, 'save'])
    router.get('/offers/:id', [OffersController, 'show'])
    router.delete('/offers/:id', [OffersController, 'destroy'])
    router
      .post('/offers/:id/send', [OffersController, 'send'])
      .use([middleware.verified(), throttleOffers])
    router.post('/offers/:id/withdraw', [OffersController, 'withdraw']).use(throttleOffers)
    router.post('/offers/:id/call-off', [OffersController, 'callOff']).use(throttleOffers)
    router.get('/offers/:id/print', [OffersController, 'print'])
    router.get('/offers/:id/record', [OffersController, 'record'])
    router.get('/offer-templates', [OfferTemplatesController, 'index'])
    router.post('/offer-templates', [OfferTemplatesController, 'save'])
    router.put('/offer-templates/:id', [OfferTemplatesController, 'save'])
    router.delete('/offer-templates/:id', [OfferTemplatesController, 'destroy'])
  })
  .prefix('/employer')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])

router
  .group(() => {
    router.get('/', [CandidateOffersController, 'show']).as('offers.show')
    // An agreement needs an address that is known to be theirs; a no does not.
    router.post('/accept', [CandidateOffersController, 'accept']).use(middleware.verified())
    router.post('/decline', [CandidateOffersController, 'decline'])
    router
      .post('/sign', [CandidateOffersController, 'sign'])
      .use([middleware.verified(), throttleSigning])
    router.get('/signed', [CandidateOffersController, 'signed']).use(throttleSigning)
    router.get('/print', [CandidateOffersController, 'print'])
    router.get('/record', [CandidateOffersController, 'record'])
  })
  .prefix('/offers/:id')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/signing/mock/:session', [SigningMockController, 'show'])
    router.post('/signing/mock/:session', [SigningMockController, 'store'])
  })
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

// Listed in config/shield.ts: it has no CSRF token.
router.post('/webhooks/signing/:provider', [SigningWebhookController, 'handle'])
