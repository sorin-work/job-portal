import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class SendAlerts extends BaseCommand {
  static commandName = 'alerts:send'
  static description = 'Email new matching jobs for the job alerts that are due'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    const { sendDueAlerts } = await import('#services/alert_service')
    const sent = await sendDueAlerts()
    this.logger.info(`${sent} alert emails queued`)
  }
}
