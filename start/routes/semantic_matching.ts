/*
|--------------------------------------------------------------------------
| Matching by meaning: the choice of candidates, and the vectors for admins
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const MeaningController = () => import('#controllers/candidate/meaning_controller')
const VectorsController = () => import('#controllers/admin/vectors_controller')

router
  .put('/profile/meaning', [MeaningController, 'update'])
  .use([middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.post('/', [VectorsController, 'start'])
    router.delete('/', [VectorsController, 'destroy'])
    router.delete('/building', [VectorsController, 'stop'])
  })
  .prefix('/admin/llm/vectors')
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])
