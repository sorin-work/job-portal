/*
|--------------------------------------------------------------------------
| Cases
|--------------------------------------------------------------------------
|
| See docs/written-cases.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import {
  throttleCaseFiles,
  throttleCaseSaves,
  throttleCaseSteps,
  throttleCaseTrials,
} from '#start/limits/written_cases'
import { CASE_FILE_KINDS } from '#services/case_files'

const CandidateCasesController = () => import('#controllers/candidate/cases_controller')
const EmployerCasesController = () => import('#controllers/employer/cases_controller')
const CaseReadingController = () => import('#controllers/employer/case_reading_controller')
const CaseFilesController = () => import('#controllers/case_files_controller')

const id = router.matchers.number()

router
  .group(() => {
    router.get('/:id', [CandidateCasesController, 'show']).as('cases.show')
    router.post('/:id/start', [CandidateCasesController, 'start']).use(throttleCaseSteps)
    router.post('/:id/save', [CandidateCasesController, 'save']).use(throttleCaseSaves)
    router.post('/:id/file', [CandidateCasesController, 'addFile']).use(throttleCaseFiles)
    router.delete('/:id/file', [CandidateCasesController, 'removeFile']).use(throttleCaseFiles)
    router.post('/:id/break', [CandidateCasesController, 'takeBreak']).use(throttleCaseSteps)
    router.post('/:id/back', [CandidateCasesController, 'comeBack']).use(throttleCaseSteps)
    router.post('/:id/resume', [CandidateCasesController, 'resume']).use(throttleCaseSteps)
    // No limit: it works once, and it must not fail when the time is up.
    router.post('/:id/hand-in', [CandidateCasesController, 'handIn'])
    router.post('/:id/decline', [CandidateCasesController, 'decline']).use(throttleCaseSteps)
    router.post('/:id/take-back', [CandidateCasesController, 'takeBack']).use(throttleCaseSteps)
  })
  .prefix('/cases')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/jobs/:id/case', [EmployerCasesController, 'edit'])
    router.put('/jobs/:id/case', [EmployerCasesController, 'update'])
    router
      .post('/jobs/:id/case/documents', [EmployerCasesController, 'addDocument'])
      .use(throttleCaseFiles)
    router.delete('/jobs/:id/case/documents/:document', [EmployerCasesController, 'removeDocument'])
    router.get('/jobs/:id/case/trial', [EmployerCasesController, 'trial'])
    router
      .post('/jobs/:id/case/trial', [EmployerCasesController, 'trialPoint'])
      .use(throttleCaseTrials)

    router.get('/applications/:id/case', [CaseReadingController, 'show'])
    router.post('/applications/:id/case', [EmployerCasesController, 'invite'])
    router.post('/applications/:id/case/way', [EmployerCasesController, 'answerWay'])
    router.post('/applications/:id/case/suggestions', [CaseReadingController, 'suggest'])
    router.put('/applications/:id/case/points/:point', [CaseReadingController, 'setLevel'])
    router.delete('/applications/:id/case/points/:point', [CaseReadingController, 'removeLevel'])
  })
  .prefix('/employer')
  .where('id', id)
  .where('document', id)
  .where('point', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])

// Signed, and whoever opens it is asked for their rights again. Answers 404 to
// everybody else, so it is not in one of the groups above.
router
  .get('/files/case/:kind/:id', [CaseFilesController, 'show'])
  .as('case.file')
  .where('id', id)
  .where('kind', new RegExp(`^(${CASE_FILE_KINDS.join('|')})$`))
  .use(middleware.noIndex())
