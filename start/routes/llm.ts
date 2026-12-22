/*
|--------------------------------------------------------------------------
| Language models, admins only
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const LlmController = () => import('#controllers/admin/llm_controller')

router
  .group(() => {
    router.get('/', [LlmController, 'index']).as('admin.llm')
    router.put('/assignments', [LlmController, 'assign'])
    router.post('/connections', [LlmController, 'store'])
    router.put('/connections/:id', [LlmController, 'update']).where('id', router.matchers.number())
    router
      .delete('/connections/:id', [LlmController, 'destroy'])
      .where('id', router.matchers.number())
    router.post('/connections/:id/test', [LlmController, 'test']).where('id', /^(\d+|env)$/)
  })
  .prefix('/admin/llm')
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])
