/*
|--------------------------------------------------------------------------
| Booking a talk with a person
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleTalkChoices, throttleTalkOffers } from '#start/limits/talks'

const CandidateTalksController = () => import('#controllers/candidate/talks_controller')
const TeamTalksController = () => import('#controllers/employer/talks_controller')

const id = router.matchers.number()

router
  .group(() => {
    router.get('/', [CandidateTalksController, 'show']).as('talks.show')
    router
      .group(() => {
        router.post('/pick', [CandidateTalksController, 'pick'])
        router.post('/none-fits', [CandidateTalksController, 'noneFits'])
        router.post('/cancel', [CandidateTalksController, 'cancel'])
      })
      .use(throttleTalkChoices)
  })
  .prefix('/talks/:id')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/applications/:id/talk', [TeamTalksController, 'show'])
    router
      .group(() => {
        router.post('/applications/:id/talk', [TeamTalksController, 'store'])
        router.put('/talks/:id', [TeamTalksController, 'update'])
        router.post('/talks/:id/times', [TeamTalksController, 'addTimes'])
        router.delete('/talks/:id/times/:slotId', [TeamTalksController, 'withdrawTime'])
        router.post('/talks/:id/cancel', [TeamTalksController, 'cancel'])
      })
      .use(throttleTalkOffers)
  })
  .prefix('/employer')
  .where('id', id)
  .where('slotId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
