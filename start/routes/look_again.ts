/*
|--------------------------------------------------------------------------
| How an interview was judged, and asking a person to look again
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleLookAgain, throttleLookAgainTeam } from '#start/limits/look_again'

const CandidateLookAgainController = () => import('#controllers/candidate/look_again_controller')
const TeamLookAgainController = () => import('#controllers/employer/look_again_controller')

const id = router.matchers.number()

router
  .group(() => {
    router.get('/judgement', [CandidateLookAgainController, 'show'])
    router.post('/look-again', [CandidateLookAgainController, 'store']).use(throttleLookAgain)
  })
  .prefix('/interviews/:id')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.post('/scorecard/release', [TeamLookAgainController, 'release'])
    router.post('/look-again', [TeamLookAgainController, 'answer'])
  })
  .prefix('/employer/applications/:id')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer(), throttleLookAgainTeam])
