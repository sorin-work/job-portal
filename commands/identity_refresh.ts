import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

export default class IdentityRefresh extends BaseCommand {
  static commandName = 'identity:refresh'
  static description =
    'Ask the identity provider about checks without a result and have it delete old sessions'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    const { refreshUnsettled } = await import('#services/identity/verification_service')
    const { sendRedactions } = await import('#services/identity/redaction_service')
    this.logger.info(`${await refreshUnsettled()} identity checks asked about`)
    this.logger.info(`${await sendRedactions()} identity sessions deleted at the provider`)
  }
}
