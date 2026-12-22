/*
|--------------------------------------------------------------------------
| Written interviews by a language model
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleInterview, throttleInterviewTrial } from '#start/limiter'

const CandidateInterviewsController = () => import('#controllers/candidate/interviews_controller')
const EmployerInterviewsController = () => import('#controllers/employer/interviews_controller')

const id = router.matchers.number()

router
  .group(() => {
    router.get('/:id', [CandidateInterviewsController, 'show']).as('interviews.show')
    router.post('/:id/start', [CandidateInterviewsController, 'start']).use(throttleInterview)
    router.post('/:id/answers', [CandidateInterviewsController, 'answer']).use(throttleInterview)
    router.post('/:id/next', [CandidateInterviewsController, 'next']).use(throttleInterview)
    router.post('/:id/person', [CandidateInterviewsController, 'person'])
  })
  .prefix('/interviews')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/jobs/:id/interview', [EmployerInterviewsController, 'edit'])
    router.put('/jobs/:id/interview', [EmployerInterviewsController, 'update'])
    router.get('/jobs/:id/interview/trial', [EmployerInterviewsController, 'trial'])
    router
      .post('/jobs/:id/interview/trial', [EmployerInterviewsController, 'trialTurn'])
      .use(throttleInterviewTrial)
    router.post('/applications/:id/interview', [EmployerInterviewsController, 'invite'])
  })
  .prefix('/employer')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
