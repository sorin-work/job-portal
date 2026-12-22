/*
|--------------------------------------------------------------------------
| Spoken answers in interviews, and the route that plays recordings
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import {
  throttleRecording,
  throttleSpeech,
  throttleWritingDown,
} from '#start/limits/spoken_interviews'
import { MEDIA_KINDS } from '#services/media_links'

const RecordingsController = () => import('#controllers/candidate/recordings_controller')
const MediaController = () => import('#controllers/media_controller')

const id = router.matchers.number()

router
  .group(() => {
    router.post('/recordings', [RecordingsController, 'store']).use(throttleRecording)
    router
      .post('/recordings/:recordingId/text', [RecordingsController, 'writeDown'])
      .use(throttleWritingDown)
    router.delete('/recordings/:recordingId', [RecordingsController, 'destroy'])
    router.post('/speech', [RecordingsController, 'speech']).use(throttleSpeech)
  })
  .prefix('/interviews/:id')
  .where('id', id)
  .where('recordingId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .get('/files/media/:kind/:id', [MediaController, 'show'])
  .as('media.show')
  .where('kind', new RegExp(`^(${MEDIA_KINDS.join('|')})$`))
  .where('id', id)
