/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const RegisterController = () => import('#controllers/auth/register_controller')
const SessionController = () => import('#controllers/auth/session_controller')

router.on('/').renderInertia('home')

router
  .group(() => {
    router.get('/register', [RegisterController, 'show']).as('register')
    router.post('/register', [RegisterController, 'store'])
    router.get('/login', [SessionController, 'create']).as('login')
    router.post('/login', [SessionController, 'store'])
  })
  .use(middleware.guest())

router.post('/logout', [SessionController, 'destroy']).as('logout').use(middleware.auth())
