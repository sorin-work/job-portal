/*
|--------------------------------------------------------------------------
| The public API, its tokens and the webhooks
|--------------------------------------------------------------------------
|
| Below /api there is no session, no cookie and no CSRF token, see
| app/middleware/not_on_api.ts. docs/public-api.md is for its users.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleWebhookSends } from '#start/limits/public_api'

const ApiJobsController = () => import('#controllers/api/jobs_controller')
const ApiApplicationsController = () => import('#controllers/api/applications_controller')
const IntegrationsController = () => import('#controllers/employer/integrations_controller')
const WebhooksController = () => import('#controllers/employer/webhooks_controller')

router
  .group(() => {
    router
      .group(() => {
        router.get('/jobs', [ApiJobsController, 'index'])
        router.get('/jobs/:id', [ApiJobsController, 'show'])
      })
      .use(middleware.apiToken({ scope: 'jobs:read' }))
    router
      .group(() => {
        router.get('/applications', [ApiApplicationsController, 'index'])
        router.get('/applications/:id', [ApiApplicationsController, 'show'])
      })
      .use(middleware.apiToken({ scope: 'applications:read' }))
    router
      .get('/applications/:id/cv', [ApiApplicationsController, 'cv'])
      .use(middleware.apiToken({ scope: 'cvs:read' }))
    // Behind a signed link instead of a token.
    router.get('/cv-files/:id', [ApiApplicationsController, 'file']).as('api.cv_file')
    router.get('/openapi.json', async ({ response }) => {
      const { openApi } = await import('#services/public_api/openapi')
      response.header('x-content-type-options', 'nosniff')
      return openApi()
    })
  })
  .prefix('/api/v1')

router
  .group(() => {
    router.get('/', [IntegrationsController, 'show']).as('employer.api')
    // Taking something away is possible for everybody who could give it.
    router.delete('/tokens/:id', [IntegrationsController, 'revokeToken'])
    router.get('/webhooks/:id', [WebhooksController, 'show'])
    router.delete('/webhooks/:id', [WebhooksController, 'destroy'])
    router.post('/webhooks/:id/off', [WebhooksController, 'off'])
    router
      .group(() => {
        router.post('/tokens', [IntegrationsController, 'createToken'])
        router.post('/webhooks', [WebhooksController, 'store'])
        router.put('/webhooks/:id', [WebhooksController, 'update'])
        router.post('/webhooks/:id/on', [WebhooksController, 'on'])
        router.post('/webhooks/:id/secret', [WebhooksController, 'newSecret'])
        router.post('/webhooks/:id/test', [WebhooksController, 'test']).use(throttleWebhookSends)
        router
          .post('/webhooks/:id/deliveries/:delivery/again', [WebhooksController, 'again'])
          .use(throttleWebhookSends)
      })
      .use(middleware.verified())
  })
  .prefix('/employer/api')
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
