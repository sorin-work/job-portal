import { BaseCommand, args } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/** For the people who run the site, when somebody complains about a shared page. */
export default class EndSharedProfile extends BaseCommand {
  static commandName = 'shared:end'
  static description = 'End the link to a shared profile, given its address'

  static options: CommandOptions = {
    startApp: true,
  }

  @args.string({ description: 'The address of the page, as somebody sent it' })
  declare address: string

  async run() {
    const { endShareAt } = await import('#services/profile_sharing')
    const share = await endShareAt(this.address)
    if (!share) {
      this.logger.error('No link that works has this address.')
      this.exitCode = 1
      return
    }
    this.logger.success(`Ended. The link was made by the account with the number ${share.userId}.`)
  }
}
