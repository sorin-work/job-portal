import db from '@adonisjs/lucid/services/db'
import mail from '@adonisjs/mail/services/main'
import type Application from '#models/application'
import type { ApplicationStatus } from '#models/application'
import ApplicationStatusChange from '#models/application_status_change'
import type User from '#models/user'
import type Company from '#models/company'
import ApplicationStatusNotification from '#mails/application_status_notification'
import { referralAfterMove } from '#services/referral_service'
import { closeTalk } from '#services/talk_service'
import { canMove, notifiesCandidate } from '#domain/pipeline'
import { placesAfterMove } from '#services/project_places'
import { recordApplicationEvent } from '#services/webhook_service'
import { offerBeforeMove } from '#services/offer_service'
import { recordRejection } from '#services/rejection_service'
import type { Explanation } from '#domain/rejection'

export class MoveRefused extends Error {}

/**
 * Moves an application to another stage, records the move and, for the
 * stages the candidate should hear about, queues an email. The row is
 * locked while it changes, so two people moving the same applicant at once
 * cannot both win and leave the history out of step.
 *
 * `explanation` is what the company tells the candidate with a rejection.
 */
export async function moveApplication(
  application: Application,
  to: ApplicationStatus,
  actor: User,
  company: Company,
  explanation?: Explanation
) {
  await application.load('job')
  const from = await db.transaction(async (trx) => {
    const row = await trx
      .from('applications')
      .where('id', application.id)
      .forUpdate()
      .select('status')
      .first()
    const current = row.status as ApplicationStatus
    if (!canMove(current, to)) {
      throw new MoveRefused(`An application in "${current}" cannot move to "${to}".`)
    }
    const refusal = await offerBeforeMove(application.id, to, trx)
    if (refusal) throw new MoveRefused(refusal)
    await trx
      .from('applications')
      .where('id', application.id)
      .update({ status: to, updated_at: new Date() })
    const change = await ApplicationStatusChange.create(
      { applicationId: application.id, fromStatus: current, toStatus: to, changedById: actor.id },
      { client: trx }
    )
    const said = await recordRejection(change, explanation, trx)
    await referralAfterMove(application.id, current, to, trx)
    await placesAfterMove(application.id, to, trx)
    await recordApplicationEvent('application.moved', application.id, trx)
    await closeTalk(application.id, to, trx)
    // Together with the move: nobody is rejected without being told.
    if (notifiesCandidate(current, to) && application.candidateEmail && !application.anonymisedAt) {
      await mail.sendLater(new ApplicationStatusNotification(application, company, to, said), {
        client: trx,
      })
    }
    return current
  })

  application.status = to
  return from
}
