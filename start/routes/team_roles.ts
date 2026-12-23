/*
|--------------------------------------------------------------------------
| Who may do what in a team
|--------------------------------------------------------------------------
|
| The right each route needs is in app/domain/employer_routes.ts.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const MembersController = () => import('#controllers/employer/members_controller')
const GivenController = () => import('#controllers/employer/given_controller')

router
  .group(() => {
    router.get('/company/members/:id', [MembersController, 'show'])
    router.put('/jobs/:id/hiring-managers', [GivenController, 'managers'])
    router.put('/applications/:id/interviewers', [GivenController, 'interviewers'])
  })
  .prefix('/employer')
  .where('id', router.matchers.number())
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
