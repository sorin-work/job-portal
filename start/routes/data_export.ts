/*
|--------------------------------------------------------------------------
| Downloading everything about oneself
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleDataExport } from '#start/limits/data_export'

const DataExportController = () => import('#controllers/account/data_export_controller')

router
  .group(() => {
    router.get('/', [DataExportController, 'show'])
    router
      .group(() => {
        router.post('/', [DataExportController, 'store']).use(throttleDataExport)
        router.post('/download', [DataExportController, 'download']).use(throttleDataExport)
        router.get('/archive', [DataExportController, 'archive']).as('data_export.archive')
        router
          .get('/files/:kind/:id', [DataExportController, 'file'])
          .where('id', router.matchers.number())
      })
      .use(middleware.candidate())
  })
  .prefix('/account/export')
  .use([middleware.noIndex(), middleware.auth()])
