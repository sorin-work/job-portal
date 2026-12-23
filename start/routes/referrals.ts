/*
|--------------------------------------------------------------------------
| Referrals
|--------------------------------------------------------------------------
|
| See docs/referrals.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ReferralsController = () => import('#controllers/referrals_controller')
const EmployerReferralsController = () => import('#controllers/employer/referrals_controller')

const id = router.matchers.number()

// For everybody, signed in or not. The code is long and random, and a wrong
// one leads to the advert like a right one.
router
  .group(() => {
    router.get('/jobs/:ref/r/:code', [ReferralsController, 'open']).as('referrals.open')
    router.post('/jobs/:ref/referral/forget', [ReferralsController, 'forget'])
  })
  .use(middleware.noIndex())

router
  .post('/jobs/:ref/referral', [ReferralsController, 'store'])
  .use([middleware.auth(), middleware.verified()])

router
  .get('/referrals', [ReferralsController, 'index'])
  .as('referrals')
  .use([middleware.noIndex(), middleware.auth()])

router
  .group(() => {
    router.get('/jobs/:id/referral', [EmployerReferralsController, 'edit'])
    router.put('/jobs/:id/referral', [EmployerReferralsController, 'update'])
    router.delete('/jobs/:id/referral', [EmployerReferralsController, 'destroy'])
    router.get('/referrals', [EmployerReferralsController, 'index']).as('employer.referrals')
    router.post('/referrals/:id/answer', [EmployerReferralsController, 'answer'])
    router.post('/referrals/:id/paid', [EmployerReferralsController, 'pay'])
  })
  .prefix('/employer')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
