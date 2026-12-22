/*
|--------------------------------------------------------------------------
| Checks of the scoring model, admins only
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ScoreChecksController = () => import('#controllers/admin/score_checks_controller')

router
  .get('/admin/score-checks', [ScoreChecksController, 'index'])
  .as('admin.score_checks')
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])
