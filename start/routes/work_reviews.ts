/*
|--------------------------------------------------------------------------
| Checking the work of a project
|--------------------------------------------------------------------------
|
| Pieces of work come in through a file here, or from a program at
| POST /api/v1/projects/:id/pieces. The rules are in app/domain/work_checks.ts.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleWorkFiles, throttleWorkReviews } from '#start/limits/work_reviews'

const ApiWorkController = () => import('#controllers/api/work_controller')
const TeamWorkController = () => import('#controllers/employer/work_checks_controller')
const OwnWorkController = () => import('#controllers/candidate/work_reviews_controller')

const id = router.matchers.number()

router
  .post('/api/v1/projects/:id/pieces', [ApiWorkController, 'store'])
  .use(middleware.apiToken({ scope: 'work:write' }))

router
  .group(() => {
    router.get('/', [TeamWorkController, 'show'])
    router.get('/settings', [TeamWorkController, 'edit'])
    router.put('/settings', [TeamWorkController, 'update'])
    router.get('/people.csv', [TeamWorkController, 'template'])
    router.post('/file', [TeamWorkController, 'upload']).use(throttleWorkFiles)
    router.get('/people/:personId', [TeamWorkController, 'person'])
    router.get('/reviews/:reviewId', [TeamWorkController, 'review'])
    router.post('/reviews/:reviewId', [TeamWorkController, 'send']).use(throttleWorkReviews)
  })
  .prefix('/employer/projects/:id/work')
  .where('id', id)
  .where('personId', id)
  .where('reviewId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.verified(), middleware.employer()])

router
  .group(() => {
    router.get('/', [OwnWorkController, 'show'])
    router
      .group(() => {
        router.post('/remarks/:reviewId/answer', [OwnWorkController, 'answer'])
        router.post('/reviews/:reviewId', [OwnWorkController, 'send'])
      })
      .use(throttleWorkReviews)
    router.get('/reviews/:reviewId', [OwnWorkController, 'review'])
  })
  .prefix('/project-places/:id/work')
  .where('id', id)
  .where('reviewId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])
