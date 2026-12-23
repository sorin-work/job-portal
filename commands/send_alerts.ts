import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class SendAlerts extends BaseCommand {
  static commandName = 'alerts:send'
  static description = 'Email new matching jobs for the job alerts that are due'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    const { runByHand } = await import('#services/scheduler/by_hand')
    await runByHand(this, 'alerts:send', (sent) => `${sent} alert emails queued`)
  }
}
