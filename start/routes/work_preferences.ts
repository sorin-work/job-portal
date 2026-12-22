import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const WorkPreferencesController = () => import('#controllers/candidate/work_preferences_controller')

router
  .put('/profile/preferences', [WorkPreferencesController, 'update'])
  .use([middleware.auth(), middleware.candidate()])
