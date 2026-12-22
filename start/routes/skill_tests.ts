/*
|--------------------------------------------------------------------------
| Skill tests
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleSkillTestAnswers, throttleSkillTestStart } from '#start/limits/skill_tests'

const SkillTestsController = () => import('#controllers/candidate/skill_tests_controller')
const AdminSkillTestsController = () => import('#controllers/admin/skill_tests_controller')

const id = router.matchers.number()

router
  .group(() => {
    router.get('/', [SkillTestsController, 'index']).as('skill_tests')
    router.get('/:id', [SkillTestsController, 'show'])
    // For confirmed addresses only: a result ends up in front of companies,
    // and new accounts are the cheap way to see all questions.
    router
      .post('/:id/start', [SkillTestsController, 'start'])
      .use([middleware.verified(), throttleSkillTestStart])
    router.put('/:id/shown', [SkillTestsController, 'setShown'])
    router
      .post('/attempts/:attemptId/answers', [SkillTestsController, 'save'])
      .use(throttleSkillTestAnswers)
    router
      .post('/attempts/:attemptId/finish', [SkillTestsController, 'finish'])
      .use(throttleSkillTestAnswers)
  })
  .prefix('/skill-tests')
  .where('id', id)
  .where('attemptId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])

router
  .group(() => {
    router.get('/', [AdminSkillTestsController, 'index']).as('admin.skill_tests')
    router.post('/', [AdminSkillTestsController, 'store'])
    router.get('/:id', [AdminSkillTestsController, 'show'])
    router.put('/:id', [AdminSkillTestsController, 'update'])
    router.post('/:id/questions', [AdminSkillTestsController, 'addQuestion'])
    router.post('/:id/import', [AdminSkillTestsController, 'import'])
    router.put('/:id/questions/:questionId', [AdminSkillTestsController, 'updateQuestion'])
    router.post('/:id/questions/:questionId/retire', [AdminSkillTestsController, 'retire'])
    router.post('/:id/questions/:questionId/restore', [AdminSkillTestsController, 'restore'])
  })
  .prefix('/admin/skill-tests')
  .where('id', id)
  .where('questionId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.admin()])
