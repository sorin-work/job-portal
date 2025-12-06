/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'

const RegisterController = () => import('#controllers/auth/register_controller')
const SessionController = () => import('#controllers/auth/session_controller')
const EmailVerificationController = () => import('#controllers/auth/email_verification_controller')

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

router
  .get('/verify-email/:id', [EmailVerificationController, 'verify'])
  .as('verify_email')
  .where('id', router.matchers.number())

router
  .group(() => {
    router.get('/verify-email', [EmailVerificationController, 'notice']).as('verify_notice')
    router.post('/verify-email/resend', [EmailVerificationController, 'resend'])
  })
  .use(middleware.auth())
