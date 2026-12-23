import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * A small loop instead of cron: every few minutes it runs the periodic
 * tasks. Each task is safe to run again, so a restart or two instances
 * running at once cost a repeated query, not wrong data.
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

  #timer: NodeJS.Timeout | null = null
  #stopping = false

  async run() {
    this.app.terminating(() => {
      this.#stopping = true
      if (this.#timer) clearTimeout(this.#timer)
    })
    this.logger.info(`scheduler started, running every ${this.every} minutes`)
    await this.tick()
  }

  private async tick() {
    if (this.#stopping) return
    try {
      const { expireJobs, remindEndingJobs } = await import('#services/expiry_service')
      const expired = await expireJobs()
      if (expired) this.logger.info(`${expired} adverts expired`)
      const reminded = await remindEndingJobs()
      if (reminded) this.logger.info(`${reminded} companies reminded of ending adverts`)
      const { closeOverdueInterviews } = await import('#services/interview_service')
      const closed = await closeOverdueInterviews()
      if (closed) this.logger.info(`${closed} unfinished interviews closed`)
      const { remindOfPersonRequests } = await import('#services/person_requests')
      const waiting = await remindOfPersonRequests()
      if (waiting) this.logger.info(`${waiting} requests to talk to a person reminded of`)
      const { endOldRequests } = await import('#services/contact_request_service')
      const ended = await endOldRequests()
      if (ended) this.logger.info(`${ended} contact requests ended without an answer`)
      const { endOldOffers } = await import('#services/project_places')
      const places = await endOldOffers()
      if (places) this.logger.info(`${places} offers of a place ended without an answer`)
      const { sendDueAlerts } = await import('#services/alert_service')
      const sent = await sendDueAlerts()
      if (sent) this.logger.info(`${sent} alert emails queued`)
      const { refreshUnsettled } = await import('#services/identity/verification_service')
      await refreshUnsettled()
      const { sendRedactions } = await import('#services/identity/redaction_service')
      await sendRedactions()
      const { deleteOldCvImports } = await import('#services/cv_import_service')
      await deleteOldCvImports()
      const { sweepRecordings } = await import('#services/recording_service')
      const swept = await sweepRecordings()
      if (swept) this.logger.info(`${swept} forgotten recordings deleted`)
      const { sweepVideos } = await import('#services/video_answer_service')
      const videos = await sweepVideos()
      if (videos) this.logger.info(`${videos} video answers deleted`)
      const talks = await import('#services/talk_service')
      await talks.releaseAbsentPeople()
      const reminders = await talks.remindOfTalks()
      if (reminders) this.logger.info(`${reminders} talks reminded of`)
      const { dropDraftsOfAbsent } = await import('#services/interview_form_service')
      const forms = await dropDraftsOfAbsent()
      if (forms) this.logger.info(`${forms} unfinished forms of former members deleted`)
      const exercises = await import('#services/exercise_service')
      const unfinished = await exercises.closeOverdueExercises()
      if (unfinished) this.logger.info(`${unfinished} unfinished coding exercises closed`)
      const tested = await exercises.checkHandIns()
      if (tested) this.logger.info(`${tested} coding exercises tested`)
      const { askAboutRewards } = await import('#services/referral_service')
      const rewards = await askAboutRewards()
      if (rewards) this.logger.info(`${rewards} companies asked about a referral reward`)
      const { workOnOffers } = await import('#services/offer_service')
      const offers = await workOnOffers()
      if (offers.expired) this.logger.info(`${offers.expired} offers ran out`)
      if (offers.reminded) this.logger.info(`${offers.reminded} candidates reminded of an offer`)
      const { refreshSignings } = await import('#services/signing/signing_service')
      await refreshSignings()
      const { deleteOldCalls } = await import('#services/llm/calls')
      await deleteOldCalls()
      const { forgetOldPractices } = await import('#services/practice_interview_service')
      await forgetOldPractices()
      const { closeOverdueAttempts } = await import('#services/skill_test_service')
      const tests = await closeOverdueAttempts()
      if (tests) this.logger.info(`${tests} skill tests closed whose time was up`)
      const { queueFinishedInterviews } = await import('#services/scorecard_service')
      const scoring = await queueFinishedInterviews()
      if (scoring) this.logger.info(`${scoring} interviews queued for scoring`)
      const { remindOfLookAgain } = await import('#services/look_again_service')
      const lookAgain = await remindOfLookAgain()
      if (lookAgain) this.logger.info(`${lookAgain} requests to look again reminded of`)
      const { remindOfWeeks } = await import('#services/engagement_service')
      const remindedWeeks = await remindOfWeeks()
      if (remindedWeeks) this.logger.info(`${remindedWeeks} contractors reminded of their hours`)
      const { remindLateStarters } = await import('#services/start_reminders')
      const starters = await remindLateStarters()
      if (starters) this.logger.info(`${starters} people reminded of what to do before a project`)
      const { tidyStart } = await import('#services/start_leftovers')
      const { files } = await tidyStart()
      if (files) this.logger.info(`${files} documents of projects deleted`)
      const { announceWaitingWeeks } = await import('#services/timesheet_service')
      const teams = await announceWaitingWeeks()
      if (teams) this.logger.info(`${teams} companies told about hours to approve`)
      const { keepMoneyMoving, watchLedger } = await import('#services/payments/upkeep')
      await keepMoneyMoving()
      await watchLedger()
      const { keepPlansRight } = await import('#services/billing/upkeep')
      await keepPlansRight()
      const { tidyWebhooks } = await import('#services/webhook_service')
      const erasures = await tidyWebhooks()
      if (erasures) this.logger.info(`${erasures} missed deletions sent to webhooks again`)
      const { tendVectors } = await import('#services/meaning/tracking')
      if (await tendVectors()) this.logger.info('vectors queued for matching by meaning')
      const { sendDueSummaries } = await import('#services/notification_summary_service')
      const summaries = await sendDueSummaries()
      if (summaries) this.logger.info(`${summaries} daily summaries queued`)
      const { deleteOldItems } = await import('#services/notification_service')
      await deleteOldItems()
      const { isStuck } = await import('#services/background/queue')
      if (await isStuck()) {
        this.logger.error('no worker sends emails: start `node ace background:work`')
      }
    } catch (error) {
      this.logger.error(`scheduled run failed: ${(error as Error).message}`)
    }
    this.#timer = setTimeout(() => this.tick(), this.every * 60_000)
  }
}
