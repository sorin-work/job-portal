import { assert } from '@japa/assert'
import { apiClient } from '@japa/api-client'
import app from '@adonisjs/core/services/app'
import env from '#start/env'
import type { Config } from '@japa/runner/types'
import { pluginAdonisJS } from '@japa/plugin-adonisjs'
import limiter from '@adonisjs/limiter/services/main'
import testUtils from '@adonisjs/core/services/test_utils'
import { sessionApiClient } from '@adonisjs/session/plugins/api_client'
import { shieldApiClient } from '@adonisjs/shield/plugins/api_client'
import { authApiClient } from '@adonisjs/auth/plugins/api_client'
import { inertiaApiClient } from '@adonisjs/inertia/plugins/api_client'

/**
 * This file is imported by the "bin/test.ts" entrypoint file
 */

export const plugins: Config['plugins'] = [
  assert(),
  apiClient(),
  pluginAdonisJS(app),
  sessionApiClient(app),
  shieldApiClient(),
  authApiClient(app),
  inertiaApiClient(app),
]

/**
 * The database is migrated once before the suites run. Every functional
 * test then runs inside a transaction that is rolled back afterwards.
 */
export const runnerHooks: Required<Pick<Config, 'setup' | 'teardown'>> = {
  setup: [
    () => testUtils.db().migrate(),
    // A model set up in .env must never be asked by a test.
    () => {
      env.set('LLM_KIND', 'openai_compatible')
      env.set('LLM_MODEL', '')
    },
  ],
  teardown: [],
}

export const configureSuite: Config['configureSuite'] = (suite) => {
  if (['browser', 'functional', 'e2e'].includes(suite.name)) {
    // Rate limits count per address, and all tests come from the same one.
    suite.onTest((test) => test.setup(() => limiter.clear()))
    suite.onGroup((group) => group.tap((test) => test.setup(() => limiter.clear())))
    return suite.setup(() => testUtils.httpServer().start())
  }
}
