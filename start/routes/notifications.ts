/*
|--------------------------------------------------------------------------
| Notifications: the bell, and who wants to hear of what by email
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleMailLinks } from '#start/limits/notifications'

const NotificationsController = () => import('#controllers/notifications_controller')
const NotificationSettingsController = () => import('#controllers/notification_settings_controller')

router
  .group(() => {
    router.get('/', [NotificationsController, 'index']).as('notifications')
    router.post('/read', [NotificationsController, 'read'])
    router.get('/:id', [NotificationsController, 'open']).where('id', router.matchers.number())
    router.get('/settings', [NotificationSettingsController, 'show']).as('notifications.settings')
    router.put('/settings', [NotificationSettingsController, 'update'])
  })
  .prefix('/notifications')
  .use([middleware.noIndex(), middleware.auth()])

// From an email, so without signing in: the signature says whose choice it is.
router
  .group(() => {
    router
      .get('/:user/:kind', [NotificationSettingsController, 'confirmStop'])
      .as('notifications.stop')
    router.post('/:user/:kind', [NotificationSettingsController, 'stop'])
  })
  .prefix('/notifications/stop')
  .where('user', router.matchers.number())
  .use([middleware.noIndex(), throttleMailLinks])
