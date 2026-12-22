/*
|--------------------------------------------------------------------------
| The house company: adverts of whoever runs the board
|--------------------------------------------------------------------------
|
| Only setting it up is here. Its adverts and applicants are worked on in
| the normal employer area, see app/middleware/employer_middleware.ts.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const HouseController = () => import('#controllers/admin/house_controller')

router
  .group(() => {
    router.get('/', [HouseController, 'show']).as('admin.house')
    router.post('/', [HouseController, 'store'])
    router.put('/mail', [HouseController, 'updateMail'])
  })
  .prefix('/admin/house')
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])
