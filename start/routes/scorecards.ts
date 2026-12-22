/*
|--------------------------------------------------------------------------
| Scorecards of written interviews
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleScoring } from '#start/limiter'

const ScorecardsController = () => import('#controllers/employer/scorecards_controller')

router
  .group(() => {
    router.post('/', [ScorecardsController, 'store']).use(throttleScoring)
    router.put('/topics/:topic', [ScorecardsController, 'correct'])
    router.delete('/topics/:topic', [ScorecardsController, 'restore'])
  })
  .prefix('/employer/applications/:id/scorecard')
  .where('id', router.matchers.number())
  .where('topic', router.matchers.number())
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
