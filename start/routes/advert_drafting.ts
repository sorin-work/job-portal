/*
|--------------------------------------------------------------------------
| Drafting and checking adverts with a language model, employers only
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleDrafting } from '#start/limiter'

const AdvertDraftingController = () => import('#controllers/employer/advert_drafting_controller')

router
  .group(() => {
    router.post('/draft', [AdvertDraftingController, 'draft'])
    router.post('/check', [AdvertDraftingController, 'check'])
  })
  .prefix('/employer/jobs')
  .use([
    middleware.noIndex(),
    middleware.auth(),
    middleware.verified(),
    middleware.employer(),
    throttleDrafting,
  ])
