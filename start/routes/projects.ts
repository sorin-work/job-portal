/*
|--------------------------------------------------------------------------
| Projects with several places
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleOffers } from '#start/limits/projects'

const ProjectsController = () => import('#controllers/employer/projects_controller')
const ProjectPeopleController = () => import('#controllers/employer/project_people_controller')
const ProjectPlacesController = () => import('#controllers/candidate/project_places_controller')

const id = router.matchers.number()

router
  .group(() => {
    router.get('/', [ProjectsController, 'index']).as('employer.projects')
    router.get('/new', [ProjectsController, 'create'])
    router.post('/', [ProjectsController, 'store'])
    router.get('/:id', [ProjectsController, 'show'])
    router.get('/:id/edit', [ProjectsController, 'edit'])
    router.put('/:id', [ProjectsController, 'update'])
    router.delete('/:id', [ProjectsController, 'destroy'])
    router.post('/:id/copy', [ProjectsController, 'copy'])
    router.post('/:id/close', [ProjectsController, 'close'])
    router.post('/:id/reopen', [ProjectsController, 'reopen'])
    router.get('/:id/people', [ProjectPeopleController, 'index'])
    router.get('/:id/pool', [ProjectPeopleController, 'pool'])
    router.post('/:id/offers', [ProjectPeopleController, 'offer']).use(throttleOffers)
    router.post('/:id/next', [ProjectPeopleController, 'next']).use(throttleOffers)
    router.post('/:id/take-out', [ProjectPeopleController, 'takeOut'])
    router.post('/:id/people/:personId/position', [ProjectPeopleController, 'move'])
  })
  .prefix('/employer/projects')
  .where('id', id)
  .where('personId', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.verified(), middleware.employer()])

router
  .group(() => {
    router.get('/', [ProjectPlacesController, 'show']).as('project_places.show')
    router.post('/accept', [ProjectPlacesController, 'accept'])
    router.post('/decline', [ProjectPlacesController, 'decline'])
    router.post('/leave', [ProjectPlacesController, 'leave'])
  })
  .prefix('/project-places/:id')
  .where('id', id)
  .use([middleware.noIndex(), middleware.auth(), middleware.candidate()])
