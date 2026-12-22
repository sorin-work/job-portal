/*
|--------------------------------------------------------------------------
| Skills, experience and education on a candidate's profile
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const ProfileEntriesController = () => import('#controllers/candidate/profile_entries_controller')

router
  .group(() => {
    router.post('/skills', [ProfileEntriesController, 'addSkill'])
    router.put('/skills/:id', [ProfileEntriesController, 'updateSkill'])
    router.delete('/skills/:id', [ProfileEntriesController, 'removeSkill'])
    router.post('/experience', [ProfileEntriesController, 'addExperience'])
    router.put('/experience/:id', [ProfileEntriesController, 'updateExperience'])
    router.delete('/experience/:id', [ProfileEntriesController, 'removeExperience'])
    router.post('/education', [ProfileEntriesController, 'addEducation'])
    router.put('/education/:id', [ProfileEntriesController, 'updateEducation'])
    router.delete('/education/:id', [ProfileEntriesController, 'removeEducation'])
  })
  .prefix('/profile')
  .where('id', router.matchers.number())
  .use([middleware.auth(), middleware.candidate()])
