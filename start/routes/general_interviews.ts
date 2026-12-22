/*
|--------------------------------------------------------------------------
| General interviews: one per field, for the companies a candidate picks
|--------------------------------------------------------------------------
|
| Taking one uses the routes in interviews.ts. See docs/general-interviews.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleScoring } from '#start/limiter'
import { GENERAL_FIELDS } from '#domain/general_interview'

const CandidateController = () => import('#controllers/candidate/general_interviews_controller')
const EmployerController = () => import('#controllers/employer/general_interviews_controller')
const AdminController = () => import('#controllers/admin/general_interviews_controller')

const number = router.matchers.number()
const field = new RegExp(`^(${GENERAL_FIELDS.join('|')})$`)

router
  .group(() => {
    router.get('/profile/interviews', [CandidateController, 'index']).as('general_interviews')
    // Every attempt costs money, so only for people with a confirmed address.
    router
      .post('/profile/interviews/:field', [CandidateController, 'open'])
      .use(middleware.verified())
    router.post('/profile/interviews/:field/stop', [CandidateController, 'stop'])
    router.delete('/profile/interviews/:field', [CandidateController, 'destroy'])
    router.post('/applications/:id/general-interviews/:field', [CandidateController, 'attach'])
    router.delete('/applications/:id/general-interviews/:field', [CandidateController, 'detach'])
  })
  .where('id', number)
  .where('field', field)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.post('/', [EmployerController, 'score']).use(throttleScoring)
    router.put('/topics/:topic', [EmployerController, 'correct'])
    router.delete('/topics/:topic', [EmployerController, 'restore'])
  })
  .prefix('/employer/applications/:id/general-interviews/:interview')
  .where('id', number)
  .where('interview', number)
  .where('topic', number)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])

router
  .group(() => {
    router.get('/', [AdminController, 'index']).as('admin.interviews')
    router.get('/:field', [AdminController, 'edit'])
    router.put('/:field', [AdminController, 'update'])
  })
  .prefix('/admin/interviews')
  .where('field', field)
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])
