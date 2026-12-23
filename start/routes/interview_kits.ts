/*
|--------------------------------------------------------------------------
| Interviews held by people: the kit of an advert and the forms about them
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleFormSaves } from '#start/limits/interview_kits'

const InterviewKitsController = () => import('#controllers/employer/interview_kits_controller')
const InterviewFormsController = () => import('#controllers/employer/interview_forms_controller')

router
  .group(() => {
    router.get('/jobs/:id/interview-kit', [InterviewKitsController, 'edit'])
    router.put('/jobs/:id/interview-kit', [InterviewKitsController, 'update'])

    router.get('/applications/:id/form', [InterviewFormsController, 'show'])
    router.post('/applications/:id/form', [InterviewFormsController, 'begin'])
    router.delete('/applications/:id/form', [InterviewFormsController, 'destroy'])
    router
      .post('/applications/:id/form/save', [InterviewFormsController, 'save'])
      .use(throttleFormSaves)
    router
      .post('/applications/:id/form/send', [InterviewFormsController, 'send'])
      .use(throttleFormSaves)
    router.post('/applications/:id/form/corrections', [InterviewFormsController, 'correct'])

    router.get('/applications/:id/forms', [InterviewFormsController, 'index'])
    router.get('/applications/:id/forms.csv', [InterviewFormsController, 'export'])
    router.post('/applications/:id/forms/reading', [InterviewFormsController, 'read'])
    router.delete('/applications/:id/forms/reading', [InterviewFormsController, 'writeAfterAll'])
  })
  .prefix('/employer')
  .where('id', router.matchers.number())
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
