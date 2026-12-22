/*
|--------------------------------------------------------------------------
| Adverts that fit a candidate's profile
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const JobsForYouController = () => import('#controllers/candidate/jobs_for_you_controller')

router
  .get('/for-you', [JobsForYouController, 'index'])
  .as('for_you')
  .use([middleware.auth(), middleware.candidate()])
