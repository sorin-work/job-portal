/*
|--------------------------------------------------------------------------
| What the language models cost, budgets, and a company's own model
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleOwnModelTest } from '#start/limits/llm_usage'

const EmployerUsageController = () => import('#controllers/employer/usage_controller')
const AdminUsageController = () => import('#controllers/admin/usage_controller')

router
  .group(() => {
    router.get('/', [EmployerUsageController, 'show']).as('employer.usage')
    router
      .group(() => {
        router.put('/connection', [EmployerUsageController, 'save'])
        router.delete('/connection', [EmployerUsageController, 'remove'])
        router.post('/connection/test', [EmployerUsageController, 'test']).use(throttleOwnModelTest)
      })
      .use(middleware.verified())
  })
  .prefix('/employer/usage')
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])

router
  .group(() => {
    router.get('/', [AdminUsageController, 'show']).as('admin.usage')
    router.put('/budget', [AdminUsageController, 'saveDefault'])
    router
      .put('/companies/:id/budget', [AdminUsageController, 'saveCompany'])
      .where('id', router.matchers.number())
  })
  .prefix('/admin/usage')
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])
