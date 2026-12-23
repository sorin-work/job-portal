import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class ExpireJobs extends BaseCommand {
  static commandName = 'jobs:expire'
  static description = 'Mark published adverts past their end date as expired'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    const { runByHand } = await import('#services/scheduler/by_hand')
    await runByHand(this, 'jobs:expire', (count) => `${count} adverts expired`)
  }
}
