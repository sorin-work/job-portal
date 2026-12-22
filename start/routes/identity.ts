/*
|--------------------------------------------------------------------------
| Identity checks
|--------------------------------------------------------------------------
|
| The routes always exist and answer 404 while IDENTITY_PROVIDER is unset.
| See docs/identity.md.
|
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { throttleIdentityRefresh, throttleIdentityStart } from '#start/limiter'
import { identityProvider } from '#services/identity/registry'

const IdentityController = () => import('#controllers/candidate/identity_controller')
const IdentityMockController = () => import('#controllers/candidate/identity_mock_controller')
const IdentityWebhookController = () => import('#controllers/webhooks/identity_controller')

// A configuration that cannot work stops the app here, not a candidate later.
identityProvider()

router
  .group(() => {
    // Checks cost money, so only for people with a confirmed address.
    router
      .post('/profile/identity', [IdentityController, 'start'])
      .use([middleware.verified(), throttleIdentityStart])
    router
      .get('/profile/identity/return', [IdentityController, 'return'])
      .use(throttleIdentityRefresh)
    router
      .post('/profile/identity/refresh', [IdentityController, 'refresh'])
      .use(throttleIdentityRefresh)
    router.get('/identity/mock/:session', [IdentityMockController, 'show'])
    router.post('/identity/mock/:session', [IdentityMockController, 'store'])
  })
  .use([middleware.auth(), middleware.candidate()])

// Listed in config/shield.ts as the one route without a CSRF token.
router.post('/webhooks/identity/:provider', [IdentityWebhookController, 'handle'])
