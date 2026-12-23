/*
|--------------------------------------------------------------------------
| Questions about an advert, for whoever reads it and for its team
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import {
  throttleTeamQuestions,
  throttleVisitorDay,
  throttleVisitorHour,
} from '#start/limits/advert_questions'

const AdvertQuestionsController = () => import('#controllers/advert_questions_controller')
const TeamQuestionsController = () => import('#controllers/employer/advert_questions_controller')

const id = router.matchers.number()

// The only route without an account that can ask a language model.
router
  .post('/jobs/:ref/ask', [AdvertQuestionsController, 'ask'])
  .use([throttleVisitorHour, throttleVisitorDay])

router
  .group(() => {
    router
      .post('/questions', [AdvertQuestionsController, 'store'])
      .use([middleware.verified(), throttleTeamQuestions])
    router.delete('/questions/:id', [AdvertQuestionsController, 'destroy']).where('id', id)
  })
  .prefix('/jobs/:ref')
  .use([middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/questions', [TeamQuestionsController, 'index'])
    router.put('/questions/ai', [TeamQuestionsController, 'ai'])
    router.post('/questions/:questionId/answer', [TeamQuestionsController, 'answer'])
    router.post('/questions/:questionId/set-aside', [TeamQuestionsController, 'setAside'])
    router.put('/answers/:answerId', [TeamQuestionsController, 'update'])
    router.delete('/answers/:answerId', [TeamQuestionsController, 'destroy'])
  })
  .prefix('/employer/jobs/:id')
  .where('id', id)
  .where('questionId', id)
  .where('answerId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
