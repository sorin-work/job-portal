/*
|--------------------------------------------------------------------------
| The talent pool and contact requests
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleTalentViews } from '#start/limiter'

const TalentProfileController = () => import('#controllers/candidate/talent_profile_controller')
const CandidateContactRequestsController = () =>
  import('#controllers/candidate/contact_requests_controller')
const TalentController = () => import('#controllers/employer/talent_controller')
const EmployerContactRequestsController = () =>
  import('#controllers/employer/contact_requests_controller')

router
  .group(() => {
    router.get('/profile/visibility', [TalentProfileController, 'show']).as('visibility')
    router.put('/profile/visibility', [TalentProfileController, 'update'])
    router.post('/profile/visibility/on', [TalentProfileController, 'switchOn'])
    router.post('/profile/visibility/off', [TalentProfileController, 'switchOff'])
    router.put('/profile/visibility/companies', [TalentProfileController, 'setCompany'])
    router
      .get('/contact-requests', [CandidateContactRequestsController, 'index'])
      .as('contact_requests')
    router.get('/contact-requests/:id', [CandidateContactRequestsController, 'show'])
    router.post('/contact-requests/:id/accept', [CandidateContactRequestsController, 'accept'])
    router.post('/contact-requests/:id/decline', [CandidateContactRequestsController, 'decline'])
  })
  .where('id', router.matchers.number())
  .use([middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/talent', [TalentController, 'index']).as('employer.talent')
    router.get('/talent/:id', [TalentController, 'show']).use(throttleTalentViews)
    router.post('/talent/:id/requests', [TalentController, 'ask'])
    router
      .get('/contact-requests', [EmployerContactRequestsController, 'index'])
      .as('employer.contact_requests')
  })
  .prefix('/employer')
  .where('id', router.matchers.uuid())
  .use([middleware.noIndex(), middleware.auth(), middleware.verified(), middleware.employer()])
