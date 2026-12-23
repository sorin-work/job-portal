/*
|--------------------------------------------------------------------------
| Where hiring gets stuck
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const HiringController = () => import('#controllers/employer/hiring_controller')

router
  .group(() => {
    router.get('/hiring', [HiringController, 'show']).as('employer.hiring')
    router.get('/hiring.csv', [HiringController, 'export'])
  })
  .prefix('/employer')
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
