/*
|--------------------------------------------------------------------------
| What language models do for a company, and the file for an auditor
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleAuditorFile } from '#start/limits/auditor'

const AuditorController = () => import('#controllers/employer/auditor_controller')
const CompanyAiController = () => import('#controllers/company_ai_controller')

router
  .group(() => {
    router.get('/', [AuditorController, 'show']).as('employer.ai')
    router.get('/file', [AuditorController, 'file']).use(throttleAuditorFile)
  })
  .prefix('/employer/ai')
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])

router.get('/companies/:slug/ai', [CompanyAiController, 'show']).as('companies.ai')
