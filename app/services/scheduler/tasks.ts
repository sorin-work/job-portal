import { DateTime } from 'luxon'
import logger from '@adonisjs/core/services/logger'
import { sendDueAlerts } from '#services/alert_service'
import { isStuck } from '#services/background/queue'
import { keepPlansRight } from '#services/billing/upkeep'
import { endOldRequests } from '#services/contact_request_service'
import { deleteOldCvImports } from '#services/cv_import_service'
import { remindOfWeeks } from '#services/engagement_service'
import { checkHandIns, closeOverdueExercises } from '#services/exercise_service'
import { expireJobs, remindEndingJobs } from '#services/expiry_service'
import { sendRedactions } from '#services/identity/redaction_service'
import { refreshUnsettled } from '#services/identity/verification_service'
import { dropDraftsOfAbsent } from '#services/interview_form_service'
import { closeOverdueInterviews } from '#services/interview_service'
import { deleteOldCalls } from '#services/llm/calls'
import { remindOfLookAgain } from '#services/look_again_service'
import { tendVectors } from '#services/meaning/tracking'
import { deleteOldItems } from '#services/notification_service'
import { sendDueSummaries } from '#services/notification_summary_service'
import { workOnOffers } from '#services/offer_service'
import { keepMoneyMoving, watchLedger } from '#services/payments/upkeep'
import { remindOfPersonRequests } from '#services/person_requests'
import { forgetOldPractices } from '#services/practice_interview_service'
import { endOldOffers } from '#services/project_places'
import { sweepRecordings } from '#services/recording_service'
import { askAboutRewards } from '#services/referral_service'
import { queueFinishedInterviews } from '#services/scorecard_service'
import { refreshSignings } from '#services/signing/signing_service'
import { closeOverdueAttempts } from '#services/skill_test_service'
import { releaseAbsentPeople, remindOfTalks } from '#services/talk_service'
import { announceWaitingWeeks } from '#services/timesheet_service'
import { sweepVideos } from '#services/video_answer_service'
import { tidyWebhooks } from '#services/webhook_service'

/** Nothing is said for false and 0. */
type Line = string | false | 0

export type Task<Result = any> = {
  /** Names the lock, and stands in the log. No two are the same. */
  name: string
  /**
   * Does one round of the work, and has to cope with a second one next to it:
   * the lock can be lost with its connection. The signal asks it to stop
   * soon; worth a look between two records where there can be thousands.
   */
  run: (signal: AbortSignal) => Promise<Result>
  /** What the log says when `run` answered something, so not for 0 or undefined. */
  done?: (result: Result) => Line | Line[]
  /** After how long the lock is given up. Half an hour if nothing is said. */
  minutes?: number
}

/** Only so that `done` knows what `run` answers. */
const task = <Result>(definition: Task<Result>): Task => definition

/**
 * All periodic work, in the order of a round. To add some, add an entry: at the
 * end before `queue:watch`, unless it goes on with what another task leaves.
 *
 * Every task finds what it has to do by itself, so nothing is lost when the
 * one before it failed or runs in another process. The order only decides
 * whether what follows happens in the same round or in the next. Where that
 * matters there is a comment.
 */
export const TASKS: Task[] = [
  // First, so that nothing below works for adverts that have ended.
  task({
    name: 'jobs:expire',
    run: () => expireJobs(),
    done: (count) => `${count} adverts expired`,
  }),
  task({
    name: 'jobs:remind',
    run: () => remindEndingJobs(),
    done: (count) => `${count} companies reminded of ending adverts`,
  }),
  // Before `interviews:score`, which takes those that are closed.
  task({
    name: 'interviews:close',
    run: () => closeOverdueInterviews(),
    done: (count) => `${count} unfinished interviews closed`,
  }),
  task({
    name: 'person_requests:remind',
    run: () => remindOfPersonRequests(),
    done: (count) => `${count} requests to talk to a person reminded of`,
  }),
  task({
    name: 'contact_requests:end',
    run: () => endOldRequests(),
    done: (count) => `${count} contact requests ended without an answer`,
  }),
  task({
    name: 'project_offers:end',
    run: () => endOldOffers(),
    done: (count) => `${count} offers of a place ended without an answer`,
  }),
  task({
    name: 'alerts:send',
    run: (signal) => sendDueAlerts(DateTime.now(), signal),
    done: (count) => `${count} alert emails queued`,
  }),
  task({ name: 'identity:refresh', run: () => refreshUnsettled() }),
  task({
    name: 'identity:redact',
    run: () => sendRedactions(),
    done: (count) => `${count} identity sessions deleted at the provider`,
  }),
  task({ name: 'cv_imports:delete_old', run: () => deleteOldCvImports() }),
  task({
    name: 'recordings:sweep',
    run: () => sweepRecordings(),
    done: (count) => `${count} forgotten recordings deleted`,
  }),
  task({
    name: 'videos:sweep',
    run: () => sweepVideos(),
    done: (count) => `${count} video answers deleted`,
  }),
  // Before `talks:remind`, or people who have left are reminded.
  task({
    name: 'talks:release_absent',
    run: () => releaseAbsentPeople(),
    done: (count) => `${count} talks without somebody who has left`,
  }),
  task({
    name: 'talks:remind',
    run: () => remindOfTalks(),
    done: (count) => `${count} talks reminded of`,
  }),
  task({
    name: 'interview_forms:drop_absent',
    run: () => dropDraftsOfAbsent(),
    done: (count) => `${count} unfinished forms of former members deleted`,
  }),
  // Closing one hands it in, and `exercises:check` runs its tests.
  task({
    name: 'exercises:close',
    run: () => closeOverdueExercises(),
    done: (count) => `${count} unfinished coding exercises closed`,
  }),
  task({
    name: 'exercises:check',
    // Up to 50 hand-ins, each with all of its tests.
    minutes: 60,
    run: () => checkHandIns(),
    done: (count) => `${count} coding exercises tested`,
  }),
  task({
    name: 'referrals:ask',
    run: () => askAboutRewards(),
    done: (count) => `${count} companies asked about a referral reward`,
  }),
  // Before `signings:refresh`, which cancels the signing of an offer that ran out.
  task({
    name: 'offers:expire_and_remind',
    run: () => workOnOffers(),
    done: ({ expired, reminded }) => [
      expired && `${expired} offers ran out`,
      reminded && `${reminded} candidates reminded of an offer`,
    ],
  }),
  task({ name: 'signings:refresh', run: () => refreshSignings() }),
  task({ name: 'llm_calls:delete_old', run: () => deleteOldCalls() }),
  task({ name: 'practice_interviews:forget', run: () => forgetOldPractices() }),
  task({
    name: 'skill_tests:close',
    run: () => closeOverdueAttempts(),
    done: (count) => `${count} skill tests closed whose time was up`,
  }),
  task({
    name: 'interviews:score',
    run: () => queueFinishedInterviews(),
    done: (count) => `${count} interviews queued for scoring`,
  }),
  task({
    name: 'look_again:remind',
    run: () => remindOfLookAgain(),
    done: (count) => `${count} requests to look again reminded of`,
  }),
  task({
    name: 'timesheets:remind',
    run: () => remindOfWeeks(),
    done: (count) => `${count} contractors reminded of their hours`,
  }),
  task({
    name: 'timesheets:announce',
    run: () => announceWaitingWeeks(),
    done: (count) => `${count} companies told about hours to approve`,
  }),
  // Settles what is open before `ledger:watch` adds it up.
  task({ name: 'payments:upkeep', run: () => keepMoneyMoving() }),
  task({ name: 'ledger:watch', run: () => watchLedger() }),
  task({ name: 'plans:upkeep', run: () => keepPlansRight() }),
  task({
    name: 'webhooks:tidy',
    run: () => tidyWebhooks(),
    done: (count) => `${count} missed deletions sent to webhooks again`,
  }),
  task({
    name: 'vectors:tend',
    run: () => tendVectors(),
    done: () => 'vectors queued for matching by meaning',
  }),
  // Before `notifications:delete_old`, so that what waits for a summary gets into it.
  task({
    name: 'notifications:summarise',
    run: () => sendDueSummaries(),
    done: (count) => `${count} daily summaries queued`,
  }),
  task({ name: 'notifications:delete_old', run: () => deleteOldItems() }),
  // Last, so that its error is at the end of a round, where people look.
  task({
    name: 'queue:watch',
    run: async () => {
      if (await isStuck()) logger.error('no worker sends emails: start `node ace background:work`')
    },
  }),
]
