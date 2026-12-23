/*
|--------------------------------------------------------------------------
| Before the start of a project
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleDocuments, throttleSteps } from '#start/limits/project_start'

const StartListsController = () => import('#controllers/employer/start_lists_controller')
const StartPeopleController = () => import('#controllers/employer/start_people_controller')
const StartStepsController = () => import('#controllers/candidate/start_steps_controller')

const id = router.matchers.number()

router
  .group(() => {
    router.get('/', [StartListsController, 'show'])
    router.get('/steps/new', [StartListsController, 'create'])
    router.post('/steps', [StartListsController, 'store']).use(throttleSteps)
    router.get('/steps/:stepId/edit', [StartListsController, 'edit'])
    router.put('/steps/:stepId', [StartListsController, 'update']).use(throttleSteps)
    router.delete('/steps/:stepId', [StartListsController, 'destroy'])
    router.post('/steps/:stepId/move', [StartListsController, 'move'])
    router.get('/people/:personId', [StartPeopleController, 'show'])
    router.post('/people/:personId/steps/:stepId/tick', [StartPeopleController, 'tick'])
    router.post('/people/:personId/steps/:stepId/waive', [StartPeopleController, 'waive'])
    router.get('/documents/:documentId', [StartPeopleController, 'document'])
    router.post('/documents/:documentId/check', [StartPeopleController, 'check'])
    router.get('/agreements', [StartListsController, 'agreements'])
    router.get('/agreements/:agreementId', [StartListsController, 'agreement'])
    router.get('/agreements/:agreementId/record', [StartListsController, 'record'])
  })
  .prefix('/employer/projects/:id/start')
  .where('id', id)
  .where('stepId', id)
  .where('personId', id)
  .where('documentId', id)
  .where('agreementId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.verified(), middleware.employer()])

router
  .group(() => {
    router.get('/steps/:stepId', [StartStepsController, 'show'])
    router.post('/steps/:stepId/read', [StartStepsController, 'read'])
    router.post('/steps/:stepId/sign', [StartStepsController, 'sign'])
    router.post('/steps/:stepId/tick', [StartStepsController, 'tick'])
    router.post('/steps/:stepId/document', [StartStepsController, 'handIn']).use(throttleDocuments)
    router.delete('/steps/:stepId/document', [StartStepsController, 'takeBack'])
    router.get('/documents/:documentId', [StartStepsController, 'document'])
    router.get('/agreements/:agreementId', [StartStepsController, 'agreement'])
    router.get('/agreements/:agreementId/record', [StartStepsController, 'record'])
  })
  .prefix('/project-places/:id')
  .where('id', id)
  .where('stepId', id)
  .where('documentId', id)
  .where('agreementId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])
