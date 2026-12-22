/*
|--------------------------------------------------------------------------
| The shortlist of an advert: applicants and people from the talent pool
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ShortlistController = () => import('#controllers/employer/shortlist_controller')

router
  .get('/employer/jobs/:id/shortlist', [ShortlistController, 'show'])
  .as('employer.shortlist')
  .where('id', router.matchers.number())
  .use([middleware.noIndex(), middleware.auth(), middleware.verified(), middleware.employer()])
