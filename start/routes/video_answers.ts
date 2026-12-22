/*
|--------------------------------------------------------------------------
| Questions answered on video or in writing
|--------------------------------------------------------------------------
|
| Recordings are played by /files/media/video/:id, see spoken_interviews.ts.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleVideoParts, throttleVideoUpload } from '#start/limits/video_answers'

const VideoAnswersController = () => import('#controllers/candidate/video_answers_controller')
const VideoQuestionsController = () => import('#controllers/employer/video_questions_controller')

const id = router.matchers.number()

router
  .group(() => {
    router.get('/', [VideoAnswersController, 'show']).as('video_answers.show')
    router.post('/agree', [VideoAnswersController, 'agree'])
    router.post('/written', [VideoAnswersController, 'write'])
    router.post('/uploads', [VideoAnswersController, 'start']).use(throttleVideoUpload)
    router
      .post('/uploads/:answerId/parts', [VideoAnswersController, 'part'])
      .use(throttleVideoParts)
    router.post('/uploads/:answerId/finish', [VideoAnswersController, 'finish'])
    router.post('/send', [VideoAnswersController, 'send'])
    router.delete('/answers/:answerId', [VideoAnswersController, 'destroy'])
  })
  .prefix('/video-answers/:id')
  .where('id', id)
  .where('answerId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/jobs/:id/video-questions', [VideoQuestionsController, 'edit'])
    router.put('/jobs/:id/video-questions', [VideoQuestionsController, 'update'])
    router.post('/applications/:id/video-questions', [VideoQuestionsController, 'ask'])
  })
  .prefix('/employer')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
