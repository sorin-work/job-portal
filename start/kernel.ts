/*
|--------------------------------------------------------------------------
| HTTP kernel file
|--------------------------------------------------------------------------
|
| The HTTP kernel file is used to register the middleware with the server
| or the router.
|
*/

import router from '@adonisjs/core/services/router'
import server from '@adonisjs/core/services/server'
import { notOnApi } from '#middleware/not_on_api'

/**
 * The error handler is used to convert an exception
 * to an HTTP response.
 */
server.errorHandler(() => import('#exceptions/handler'))

/**
 * The server middleware stack runs middleware on all the HTTP
 * requests, even if there is no route registered for
 * the request URL.
 */
server.use([
  () => import('#middleware/container_bindings_middleware'),
  () => import('@adonisjs/static/static_middleware'),
  () => import('@adonisjs/cors/cors_middleware'),
  () => import('@adonisjs/vite/vite_middleware'),
  notOnApi(() => import('@adonisjs/inertia/inertia_middleware')),
])

/**
 * The router middleware stack runs middleware on all the HTTP
 * requests with a registered route. The public API and what other sites put
 * in a frame have no session and no cookies, so what is about them stays off
 * those routes.
 */
router.use([
  () => import('#middleware/shared_profile_middleware'),
  () => import('@adonisjs/core/bodyparser_middleware'),
  notOnApi(() => import('@adonisjs/session/session_middleware')),
  notOnApi(() => import('@adonisjs/shield/shield_middleware')),
  notOnApi(() => import('@adonisjs/auth/initialize_auth_middleware')),
  notOnApi(() => import('#middleware/silent_auth_middleware')),
])

/**
 * Named middleware collection must be explicitly assigned to
 * the routes or the routes group.
 */
export const middleware = router.named({
  guest: () => import('#middleware/guest_middleware'),
  auth: () => import('#middleware/auth_middleware'),
  verified: () => import('#middleware/verified_middleware'),
  employer: () => import('#middleware/employer_middleware'),
  candidate: () => import('#middleware/candidate_middleware'),
  admin: () => import('#middleware/admin_middleware'),
  apiToken: () => import('#middleware/api_token_middleware'),
  noIndex: () => import('#middleware/no_index_middleware'),
})
