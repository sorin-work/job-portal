/*
|--------------------------------------------------------------------------
| Slack and Microsoft Teams
|--------------------------------------------------------------------------
|
| Channels that hear about applications, for owners. docs/slack-and-teams.md
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleChatTests } from '#start/limits/chat_webhooks'

const ChatController = () => import('#controllers/employer/chat_controller')

router
  .group(() => {
    router.get('/', [ChatController, 'index']).as('employer.chat')
    router.get('/:id', [ChatController, 'show'])
    // Stopping is possible for everybody who could start it.
    router.post('/:id/off', [ChatController, 'off'])
    router.delete('/:id', [ChatController, 'destroy'])
    router
      .group(() => {
        router.post('/', [ChatController, 'store'])
        router.post('/:id', [ChatController, 'update'])
        router.post('/:id/on', [ChatController, 'on'])
        router.post('/:id/test', [ChatController, 'test']).use(throttleChatTests)
      })
      .use(middleware.verified())
  })
  .prefix('/employer/chat')
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
