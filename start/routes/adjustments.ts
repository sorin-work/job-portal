/*
|--------------------------------------------------------------------------
| More time, breaks and a person instead
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import {
  throttleAdjustments,
  throttlePersonAnswers,
  throttleTakingBack,
} from '#start/limits/adjustments'

const CandidateAdjustmentsController = () => import('#controllers/candidate/adjustments_controller')
const PersonRequestsController = () => import('#controllers/employer/person_requests_controller')

const id = router.matchers.number()

router
  .group(() => {
    router
      .group(() => {
        router.put('/profile/time', [CandidateAdjustmentsController, 'time'])
        router.post('/exercises/:id/break', [CandidateAdjustmentsController, 'exerciseBreak'])
        router.post('/exercises/:id/back', [CandidateAdjustmentsController, 'exerciseBack'])
        router.post('/skill-tests/attempts/:id/break', [
          CandidateAdjustmentsController,
          'testBreak',
        ])
        router.post('/skill-tests/attempts/:id/back', [CandidateAdjustmentsController, 'testBack'])
      })
      .use(throttleAdjustments)
    router
      .post('/interviews/:id/take-back', [CandidateAdjustmentsController, 'takeBack'])
      .use(throttleTakingBack)
  })
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .post('/employer/applications/:id/person', [PersonRequestsController, 'answer'])
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer(), throttlePersonAnswers])
