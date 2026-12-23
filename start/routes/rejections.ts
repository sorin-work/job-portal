/*
|--------------------------------------------------------------------------
| Drafts of what to tell a rejected applicant, employers only
|--------------------------------------------------------------------------
|
| Rejecting itself is POST /employer/applications/:id/status.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleRejectionDrafts } from '#start/limits/rejections'

const RejectionsController = () => import('#controllers/employer/rejections_controller')

router
  .post('/employer/applications/:id/rejection-draft', [RejectionsController, 'draft'])
  .where('id', router.matchers.number())
  .use([
    middleware.noIndex(),
    middleware.auth(),
    middleware.verified(),
    middleware.employer(),
    throttleRejectionDrafts,
  ])
