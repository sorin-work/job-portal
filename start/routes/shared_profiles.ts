/*
|--------------------------------------------------------------------------
| A profile to share
|--------------------------------------------------------------------------
|
| Below /shared nobody needs to be signed in and no cookie is set, see
| app/middleware/shared_profile_middleware.ts and docs/shared-profile.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleShares } from '#start/limits/shared_profiles'

const SharedProfilesController = () => import('#controllers/shared_profiles_controller')
const ProfileSharesController = () => import('#controllers/candidate/profile_shares_controller')

router.get('/shared/:token', [SharedProfilesController, 'show']).as('shared_profile')

router
  .group(() => {
    router.get('/', [ProfileSharesController, 'index']).as('profile_shares')
    // A confirmed address, so that nobody makes pages here by the hundred.
    router.get('/new', [ProfileSharesController, 'create']).use(middleware.verified())
    router
      .post('/', [ProfileSharesController, 'store'])
      .use([middleware.verified(), throttleShares])
    router.get('/:id', [ProfileSharesController, 'edit'])
    router.put('/:id', [ProfileSharesController, 'update']).use(throttleShares)
    // Without a limit: nothing may be in the way of this one.
    router.post('/:id/end', [ProfileSharesController, 'end'])
  })
  .prefix('/profile/shared')
  .where('id', router.matchers.number())
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])
