/*
|--------------------------------------------------------------------------
| Coding exercises
|--------------------------------------------------------------------------
|
| See docs/coding-exercises.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleCodeRuns, throttleCodeSaves } from '#start/limits/coding_exercises'
import { codeRunner } from '#services/code_runner/registry'

const CandidateExercisesController = () => import('#controllers/candidate/exercises_controller')
const EmployerExercisesController = () => import('#controllers/employer/exercises_controller')

// A configuration that cannot work stops the app here, not a candidate later.
codeRunner()

const id = router.matchers.number()

router
  .group(() => {
    router.get('/:id', [CandidateExercisesController, 'show']).as('exercises.show')
    router.post('/:id/start', [CandidateExercisesController, 'start']).use(throttleCodeSaves)
    router.post('/:id/run', [CandidateExercisesController, 'run']).use(throttleCodeRuns)
    router.post('/:id/save', [CandidateExercisesController, 'save']).use(throttleCodeSaves)
    router.post('/:id/resume', [CandidateExercisesController, 'resume']).use(throttleCodeSaves)
    // No limit: it works once, and it must not fail when the time is up.
    router.post('/:id/hand-in', [CandidateExercisesController, 'handIn'])
    router.post('/:id/decline', [CandidateExercisesController, 'decline'])
  })
  .prefix('/exercises')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/jobs/:id/exercise', [EmployerExercisesController, 'edit'])
    router.put('/jobs/:id/exercise', [EmployerExercisesController, 'update'])
    router.get('/jobs/:id/exercise/trial', [EmployerExercisesController, 'trial'])
    router
      .post('/jobs/:id/exercise/trial', [EmployerExercisesController, 'trialRun'])
      .use(throttleCodeRuns)
    router.get('/applications/:id/exercise', [EmployerExercisesController, 'show'])
    router.post('/applications/:id/exercise', [EmployerExercisesController, 'invite'])
  })
  .prefix('/employer')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
