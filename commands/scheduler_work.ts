import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * A small loop instead of cron: every few minutes it runs the periodic tasks,
 * which are listed in app/services/scheduler/tasks.ts. Several can run at
 * once; a task is only ever done by one of them. See docs/scheduler.md.
 */
export default class SchedulerWork extends BaseCommand {
  static commandName = 'scheduler:work'
  static description =
    'Run the periodic tasks of the site (what has run out, reminders, job alerts, clean-up, work for the queue) in a loop'

  static options: CommandOptions = {
    startApp: true,
    staysAlive: true,
  }

  @flags.number({ description: 'Minutes between runs', default: 15 })
  declare every: number

  async run() {
    if (!(this.every > 0)) {
      this.logger.error('--every takes a number of minutes above zero')
      process.exitCode = 1
      return this.terminate()
    }
    const { Scheduler } = await import('#services/scheduler/run')
    const { TASKS } = await import('#services/scheduler/tasks')
    // Told to stop while everything was still being loaded.
    if (this.app.isTerminating || this.app.isTerminated) return
    const scheduler = new Scheduler(this.every, TASKS)
    this.app.terminating(() => scheduler.stop())
    scheduler.start()
    this.logger.info(`scheduler started, running every ${this.every} minutes`)
  }
}
