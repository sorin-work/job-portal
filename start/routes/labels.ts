/*
|--------------------------------------------------------------------------
| Labels on applicants, and the lists across adverts that they make
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleLabels } from '#start/limits/labels'

const LabelsController = () => import('#controllers/employer/labels_controller')
const LabelledController = () => import('#controllers/employer/labelled_controller')

router
  .group(() => {
    router.get('/labels', [LabelsController, 'index'])
    router.get('/labels/:id', [LabelsController, 'show'])
    router.put('/labels/:id', [LabelsController, 'update'])
    router.post('/labels/:id/merge', [LabelsController, 'merge'])
    router.delete('/labels/:id', [LabelsController, 'destroy'])

    router
      .group(() => {
        router.post('/jobs/:id/applicants/labels', [LabelledController, 'many'])
        router.post('/applications/:id/labels', [LabelledController, 'applicant'])
        router.delete('/applications/:id/labels/:label', [LabelledController, 'offApplicant'])
        router.post('/contact-requests/:id/labels', [LabelledController, 'contact'])
        router.delete('/contact-requests/:id/labels/:label', [LabelledController, 'offContact'])
      })
      .use(throttleLabels)
  })
  .prefix('/employer')
  .where('id', router.matchers.number())
  .where('label', router.matchers.number())
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
