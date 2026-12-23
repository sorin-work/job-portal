/*
|--------------------------------------------------------------------------
| Practice interviews, which nobody but the candidate knows about
|--------------------------------------------------------------------------
|
| See docs/practice-interviews.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttlePracticeAnswer, throttlePracticeStart } from '#start/limits/practice_interviews'

const PracticeController = () => import('#controllers/candidate/practice_interviews_controller')

router
  .group(() => {
    router.get('/', [PracticeController, 'show']).as('practice_interview')
    // Every one costs money, so only for people with a confirmed address.
    router
      .post('/', [PracticeController, 'start'])
      .use([middleware.verified(), throttlePracticeStart])
    router
      .post('/answers', [PracticeController, 'answer'])
      .use([middleware.verified(), throttlePracticeAnswer])
  })
  .prefix('/practice-interview')
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])
