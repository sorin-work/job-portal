/*
|--------------------------------------------------------------------------
| Background work, admins only
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const BackgroundJobsController = () => import('#controllers/admin/background_jobs_controller')

router
  .group(() => {
    router.get('/', [BackgroundJobsController, 'index']).as('admin.background')
    router.post('/retry', [BackgroundJobsController, 'retry'])
    router
      .post('/:id/retry', [BackgroundJobsController, 'retry'])
      .where('id', { match: /^\d{1,15}$/, cast: Number })
  })
  .prefix('/admin/background')
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])
