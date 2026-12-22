import type { ApplicationService } from '@adonisjs/core/types'
import env from '#start/env'

/**
 * Runs a worker for background jobs inside the web process, so that a plain
 * `npm run dev` sends its emails. Switched off with WORKER_IN_WEB=false where
 * `node ace background:work` runs next to it, as in docker-compose.yml.
 */
export default class WorkerProvider {
  constructor(protected app: ApplicationService) {}

  async ready() {
    if (env.get('WORKER_IN_WEB') === false) return
    const { startWorker } = await import('#services/background/worker')
    startWorker()
  }
}
