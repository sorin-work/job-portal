/*
|--------------------------------------------------------------------------
| Contractors and timesheets
|--------------------------------------------------------------------------
|
| The contractor's side is open to every account and finds engagements by
| the person: an admin can be a contractor of the board's own company.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleEngagements, throttleHours } from '#start/limits/contractors'

const WorkController = () => import('#controllers/candidate/work_controller')
const WeeksController = () => import('#controllers/candidate/weeks_controller')
const EngagementsController = () => import('#controllers/employer/engagements_controller')
const TimesheetsController = () => import('#controllers/employer/timesheets_controller')

const id = router.matchers.number()
const monday = /^20\d\d-\d\d-\d\d$/

router
  .group(() => {
    router.get('/', [WorkController, 'index']).as('work')
    router.get('/:id', [WorkController, 'show']).as('work.show')
    router.put('/:id/time-zone', [WorkController, 'timeZone'])
    router.get('/:id/weeks/:monday', [WeeksController, 'show']).as('work.week')
    router.put('/:id/weeks/:monday', [WeeksController, 'update']).use(throttleHours)
    router.post('/:id/weeks/:monday/take-back', [WeeksController, 'takeBack']).use(throttleHours)
    router.put('/:id/weeks/:monday/correction', [WeeksController, 'correct']).use(throttleHours)
    router.delete('/:id/weeks/:monday/correction', [WeeksController, 'discard']).use(throttleHours)
  })
  .prefix('/work')
  .where('id', id)
  .where('monday', monday)
  .use([middleware.noIndex(), middleware.auth()])

router
  .group(() => {
    router.get('/', [EngagementsController, 'index']).as('employer.work')
    router.get('/new', [EngagementsController, 'create'])
    router.post('/', [EngagementsController, 'store']).use(throttleEngagements)
    router.get('/:id', [EngagementsController, 'show'])
    router.put('/:id', [EngagementsController, 'update']).use(throttleEngagements)
    router.post('/:id/rates', [EngagementsController, 'rate']).use(throttleEngagements)
    router.delete('/:id', [EngagementsController, 'destroy']).use(throttleEngagements)
    router.get('/weeks/:id', [TimesheetsController, 'show'])
    router.post('/weeks/:id/approve', [TimesheetsController, 'approve'])
    router.post('/weeks/:id/return', [TimesheetsController, 'sendBack'])
    router
      .post('/weeks/:id/correction', [TimesheetsController, 'askForCorrection'])
      .use(throttleEngagements)
  })
  .prefix('/employer/work')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.employer()])
