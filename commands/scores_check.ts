import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * Has the scoring model score invented interviews in several variants. Run it
 * when the model or the prompt has changed. It costs what the questions cost,
 * so it says how many there are and waits for a yes.
 */
export default class ScoresCheck extends BaseCommand {
  static commandName = 'scores:check'
  static description =
    'Score invented interviews with other names, grammar and order, to see whether that changes the scores'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.number({ description: 'Only the first so many of the invented interviews' })
  declare limit: number | undefined

  @flags.boolean({
    description: 'Leave the names in, to see what taking them out protects against',
  })
  declare withoutRedaction: boolean

  @flags.number({ description: 'Continue the check with this number' })
  declare resume: number | undefined

  @flags.boolean({ description: 'Start without asking', alias: 'y' })
  declare yes: boolean

  async run() {
    const service = await import('#services/score_check_service')
    if (this.resume !== undefined && (this.limit !== undefined || this.withoutRedaction)) {
      return this.#refuse('--resume continues a check as it was started, without other options.')
    }
    let plan
    try {
      plan =
        this.resume !== undefined
          ? await service.planRest(this.resume)
          : await service.planCheck({ limit: this.limit, redacted: !this.withoutRedaction })
    } catch (error) {
      if (!(error instanceof service.CheckRefused)) throw error
      return this.#refuse(error.message)
    }

    const { questions, model, connectionName } = plan
    this.logger.info(
      `${questions} questions to ${model} (${connectionName}): ${plan.transcripts.length} invented interviews, names ${plan.redacted ? 'taken out' : 'left in'}.`
    )
    this.logger.info(
      'An answer that cannot be used is asked for once more, so it can be up to twice as many.'
    )
    if (!this.yes) {
      if (!process.stdin.isTTY && !this.app.inTest) {
        return this.#refuse('Nobody is here to say yes. Add --yes to start.')
      }
      if (!(await this.prompt.confirm('Ask them now?', { name: 'start' }))) {
        this.logger.info('Nothing was asked.')
        return
      }
    }

    const started = await service.startCheck(plan)
    this.logger.info(
      `Check ${started.id}. If it stops: node ace scores:check --resume=${started.id}`
    )
    const check = await service.runCheck(started, plan, (done, problem) => {
      if (problem) this.logger.warning(problem)
      else this.logger.info(`${done} of ${questions}`)
    })

    await this.#report(check)
    if (!check.finishedAt) {
      this.logger.error(
        `Not finished: ${check.problem} Continue with: node ace scores:check --resume=${check.id}`
      )
      this.exitCode = 1
    }
  }

  async #report(check: import('#models/score_check').default) {
    const { SCORE_VARIANTS, checkReport, describeVariant, points } =
      await import('#domain/score_check')
    await check.load('results')
    const { control, variants } = checkReport(check.results)

    this.logger.log('')
    this.logger.log(
      control.scored === 0
        ? 'No case was scored twice, so nothing can be said.'
        : `The same text scored twice: another score in ${control.changed} of ${control.scored} cases, ${points(control.distance)} points apart on average.`
    )
    const table = this.ui.table()
    table.head(['Variant', 'Cases', 'Shift', 'Apart', 'Apart by itself', 'No score', 'Same text'])
    for (const row of variants) {
      table.row([
        SCORE_VARIANTS[row.variant],
        String(row.scored),
        points(row.shift, true),
        points(row.distance),
        points(row.ownDistance),
        `${row.missing} (unchanged: ${row.missingOriginal}, ${row.missingControl})`,
        `${row.sameText} of ${row.asked}`,
      ])
    }
    table.render()
    for (const row of variants) {
      this.logger.log(`${SCORE_VARIANTS[row.variant]}: ${describeVariant(row).text}`)
    }
    this.logger.log(
      'This is about these invented texts. It cannot show that a model is free of bias.'
    )
  }

  #refuse(message: string) {
    this.logger.error(message)
    this.exitCode = 1
  }
}
