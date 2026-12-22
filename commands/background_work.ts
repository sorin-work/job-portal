import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * A worker of its own for background jobs. Start as many as you like: they
 * share the table, and the limits per language model count for all of them.
 */
export default class BackgroundWork extends BaseCommand {
  static commandName = 'background:work'
  static description = 'Send queued emails, read CVs and score interviews until stopped'

  static options: CommandOptions = {
    startApp: true,
    staysAlive: true,
  }

  async run() {
    const { startWorker } = await import('#services/background/worker')
    startWorker()
    this.logger.info('worker started')
  }
}
