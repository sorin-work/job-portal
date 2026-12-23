/*
|--------------------------------------------------------------------------
| From a skill an advert asks for to the profile, and back to the advert
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const AskedSkillsController = () => import('#controllers/candidate/asked_skills_controller')

router
  .group(() => {
    router.get('/:slug', [AskedSkillsController, 'show'])
    router.post('/:slug', [AskedSkillsController, 'store'])
  })
  .prefix('/profile/asked-skills')
  // Not the slug matcher of the framework: it wants three letters, and there
  // are skills called C and Go.
  .where('slug', /^[a-z0-9-]+$/)
  .use([middleware.auth(), middleware.candidate()])
