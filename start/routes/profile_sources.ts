/*
|--------------------------------------------------------------------------
| Filling in the profile from GitHub and LinkedIn
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleGithub, throttleLinkedIn } from '#start/limits/profile_sources'

const ProfileSourcesController = () => import('#controllers/candidate/profile_sources_controller')
const CvImportController = () => import('#controllers/candidate/cv_import_controller')

router
  .group(() => {
    router.get('/github', [ProfileSourcesController, 'github'])
    router.post('/github/connect', [ProfileSourcesController, 'connect']).use(throttleGithub)
    router.get('/github/callback', [ProfileSourcesController, 'callback'])

    router.get('/linkedin', [ProfileSourcesController, 'linkedin'])
    // Also named in config/bodyparser.ts, so that the file is not written to disk.
    router.post('/linkedin', [ProfileSourcesController, 'upload']).use(throttleLinkedIn)

    for (const page of ['/github', '/linkedin']) {
      router.put(page, [CvImportController, 'save'])
      router.delete(page, [CvImportController, 'discard'])
    }
    router
      .delete('/links/:id', [ProfileSourcesController, 'removeLink'])
      .where('id', router.matchers.number())
  })
  .prefix('/profile')
  .use([middleware.auth(), middleware.candidate()])
