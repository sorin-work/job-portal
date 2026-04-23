import env from '#start/env'
import { defineConfig, stores } from '@adonisjs/limiter'

const limiterConfig = defineConfig({
  default: env.get('LIMITER_STORE', 'database'),
  stores: {
    /**
     * Counters in PostgreSQL, so they hold across restarts and across more
     * than one app container.
     */
    database: stores.database({
      tableName: 'rate_limits',
    }),

    /**
     * For the tests.
     */
    memory: stores.memory({}),
  },
})

export default limiterConfig

declare module '@adonisjs/limiter/types' {
  export interface LimitersList extends InferLimiters<typeof limiterConfig> {}
}
