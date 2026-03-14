import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class ExpireJobs extends BaseCommand {
  static commandName = 'jobs:expire'
  static description = 'Mark published adverts past their end date as expired'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    const { expireJobs } = await import('#services/expiry_service')
    const count = await expireJobs()
    this.logger.info(`${count} adverts expired`)
  }
}
