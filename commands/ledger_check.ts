import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/** Changes nothing. Ends with an error code when something is wrong, for a monitor. */
export default class LedgerCheck extends BaseCommand {
  static commandName = 'ledger:check'
  static description =
    'Check that the ledger of invoices and payments adds up and says the same as the records'

  static options: CommandOptions = {
    startApp: true,
  }

  async run() {
    const { checkLedger } = await import('#services/payments/ledger')
    const { transactions, problems } = await checkLedger()
    for (const problem of problems) this.logger.error(problem)
    if (problems.length) this.exitCode = 1
    else this.logger.success(`${transactions} transactions, and they add up`)
  }
}
