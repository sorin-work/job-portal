/*
|--------------------------------------------------------------------------
| Filling in the profile from the CV
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleCvImport } from '#start/limiter'

const CvImportController = () => import('#controllers/candidate/cv_import_controller')

router
  .group(() => {
    router.get('/', [CvImportController, 'show']).as('cv_import')
    // Like applying, for confirmed addresses only: every start costs a call
    // to a model.
    router.post('/', [CvImportController, 'start']).use([middleware.verified(), throttleCvImport])
    router.put('/', [CvImportController, 'save'])
    router.delete('/', [CvImportController, 'discard'])
  })
  .prefix('/profile/cv-import')
  .use([middleware.auth(), middleware.candidate()])
