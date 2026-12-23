/*
|--------------------------------------------------------------------------
| Open jobs on the company's own site
|--------------------------------------------------------------------------
|
| Below /embed there is no session, no cookie and no CSRF token, see
| app/middleware/not_on_api.ts. docs/embedded-jobs.md has the rest.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const EmbeddedJobsController = () => import('#controllers/embedded_jobs_controller')
const EmployerEmbeddedJobsController = () =>
  import('#controllers/employer/embedded_jobs_controller')

router.get('/embed/jobs.js', [EmbeddedJobsController, 'script'])
router.get('/embed/:company', [EmbeddedJobsController, 'show']).as('embed.show')
router.get('/embed/:company/jobs.json', [EmbeddedJobsController, 'json'])

// Before signing in, so that it is still known afterwards.
router
  .get('/jobs/:ref/apply/from-site', [EmbeddedJobsController, 'apply'])
  .use(middleware.noIndex())

router
  .get('/employer/embed', [EmployerEmbeddedJobsController, 'show'])
  .as('employer.embed')
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
