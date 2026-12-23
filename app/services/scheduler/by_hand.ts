import type { BaseCommand } from '@adonisjs/core/ace'
import { runTask } from '#services/scheduler/run'
import { TASKS } from '#services/scheduler/tasks'

/**
 * For the commands that run a task of the scheduler. They take the same lock.
 * That another process is at it already is not an error: the work is done.
 */
export async function runByHand(
  command: BaseCommand,
  name: string,
  say: (count: number) => string
) {
  const task = TASKS.find((candidate) => candidate.name === name)
  if (!task) throw new Error(`The scheduler has no task ${name}`)
  const outcome = await runTask(task)
  if (outcome.state === 'done') {
    command.logger.info(say(outcome.result))
  } else if (outcome.state === 'busy') {
    command.logger.warning(`${name}: another process is doing this right now, nothing done here`)
  } else {
    command.logger.error(`${name} did not work, the log above says why`)
    command.exitCode = 1
  }
}
