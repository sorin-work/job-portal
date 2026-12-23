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
    const { runByHand } = await import('#services/scheduler/by_hand')
    await runByHand(this, 'identity:refresh', (count) => `${count} identity checks asked about`)
    await runByHand(
      this,
      'identity:redact',
      (count) => `${count} identity sessions deleted at the provider`
    )
  }
}
