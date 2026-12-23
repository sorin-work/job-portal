import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import User from '#models/user'
import Tag from '#models/tag'
import CompanyMember from '#models/company_member'
import { deleteCv } from '#services/cv_storage'
import { inBackground } from '#services/identity/background'
import { forgetJobsOf } from '#services/background/queue'
import { deleteArchives, forgetExportsOf } from '#services/data_export/service'
import { forgetItemsAbout } from '#services/notification_service'
import { forgetOwnConnection } from '#services/llm/company_connection'
import { queueRedactions, sendRedactions } from '#services/identity/redaction_service'
import { forgetContractor } from '#services/engagement_service'
import { moneyOnItsWay } from '#services/payments/payee_deletion'
import { deleteFiles, recordingFilesOf } from '#services/recording_service'
import { forgetReferralsOf } from '#services/referral_service'
import { releaseAbsentPeople, removeTalks } from '#services/talk_service'
import { isLastManager } from '#services/team_service'
import { removeVideoRequests } from '#services/video_answer_service'
import { endBilling } from '#services/billing/billing_service'
import { closeProjectsOf, forgetPlacesOf } from '#services/project_places'
import { recordApplicationEvent } from '#services/webhook_service'
import { forgetOffersOf } from '#services/offer_service'
import { dropDraftsOf, removeInterviewForms } from '#services/interview_form_service'
import { forgetRejectionsOf } from '#services/rejection_service'
import { cancelSessions, type SigningSessions } from '#services/signing/signing_service'

export class DeletionRefused extends Error {}

export const ANONYMOUS_NAME = 'Deleted candidate'

/**
 * Deletes an account.
 *
 * Candidates: every application stays as an anonymous row, so the company's
 * counts and history still add up, but the name, contact details, headline,
 * profile copy, cover letter, answers, interviews with their recordings,
 * coding exercises, answers on video, talks, work preferences, CV and what a
 * company told them with a rejection are removed. Profile, skills, experience, education, preferences, saved jobs and
 * alerts go with the account, and so do their general interviews and where those
 * were shown, the skill tests they took, the tags that only their skills used,
 * the entry in the talent pool, every contact request with the details a company
 * got through one, their places in projects, and the identity checks, which the
 * provider is asked to delete as well. Emails and other work still waiting for
 * the account go too, and so does what the bells of the companies had about
 * them. Webhooks of the companies are told, so that copies fetched through the
 * API can be deleted there.
 * An archive they had made with all of their data is deleted too, and the log of it.
 * An offer they accepted stays with the company, with their name in it, because
 * it is an agreement between the two; all other offers are deleted.
 * What becomes of referrals, on both sides, is at `forgetReferralsOf`.
 * Hours a company approved are kept without name or notes, all other weeks go;
 * see forgetContractor.
 * Issued invoices stay as they are, and while money is on its way to somebody the
 * account stays as well; see moneyOnItsWay.
 * What people of the company wrote into forms about talks with them goes as well.
 * Notes and ratings the company wrote are kept; they are the company's records
 * (see the roadmap).
 *
 * Employers: the company stays with its other members. The last owner of a
 * company with other members has to hand over first. If nobody is left,
 * published adverts are closed so they stop taking applications, and the key
 * of the company's own AI model is deleted; open projects are closed, and
 * whoever waits for a place in them is told; a plan the company pays for ends
 * at once, see endBilling. None of this is so for the house company: its admins
 * are always there. API tokens that they made stop. Their unfinished forms about
 * talks with applicants go, those they sent stay without a name.
 */
export async function deleteAccount(user: User) {
  if (user.isAdmin) {
    throw new DeletionRefused('Admin accounts are removed by another admin, not from here.')
  }

  const files: string[] = []
  const skillTags: number[] = []
  const recordings: string[] = []
  const archives: string[] = []
  const signings: SigningSessions = []
  let leaves: number | undefined

  await db.transaction(async (trx) => {
    await forgetReferralsOf(user, trx)
    if (user.isCandidate) {
      // Changes to the profile lock this row too, so no skill is added while
      // its tag is being cleaned up.
      await trx.from('users').where('id', user.id).forUpdate().select('id')
      await forgetItemsAbout(user.id, trx)
      const applications = await trx
        .from('applications')
        .where('candidate_id', user.id)
        .select('id', 'cv_path')
      const ids = applications.map((row) => row.id as number)
      files.push(
        ...(applications.map((row) => row.cv_path as string | null).filter((p) => !!p) as string[])
      )

      if (ids.length) {
        signings.push(...(await forgetOffersOf(ids, trx)))
        await forgetRejectionsOf(ids, trx)
        await trx.from('application_answers').whereIn('application_id', ids).delete()
        await removeTalks(ids, trx)
        // Nobody talks to them any more, so nobody needs the page for it.
        await trx.from('company_member_applicants').whereIn('application_id', ids).delete()
        recordings.push(...(await removeVideoRequests(ids, trx)))
        recordings.push(...(await recordingFilesOf(ids, trx)))
        await removeInterviewForms(ids, trx)
        // With everything said in them.
        await trx.from('interviews').whereIn('application_id', ids).delete()
        await trx.from('application_general_interviews').whereIn('application_id', ids).delete()
        // With the code and every run of it.
        await trx.from('coding_attempts').whereIn('application_id', ids).delete()
        await trx.from('applications').whereIn('id', ids).update({
          candidate_id: null,
          candidate_name: ANONYMOUS_NAME,
          candidate_email: null,
          candidate_phone: null,
          candidate_headline: null,
          profile_snapshot: null,
          cover_letter: null,
          cv_path: null,
          cv_name: null,
          preferences: null,
          source: null,
          anonymised_at: DateTime.now().toJSDate(),
          updated_at: DateTime.now().toJSDate(),
        })
        // Their systems may hold copies, which have to go as well.
        await recordApplicationEvent('application.erased', ids, trx)
      }

      // After the applications, which are locked before projects everywhere.
      await forgetPlacesOf(user.id, trx)

      // With the scores, and every company's corrections of them.
      await trx.from('interviews').where('candidate_id', user.id).delete()

      await trx.from('time_choices').where('user_id', user.id).delete()

      const profile = await trx.from('candidate_profiles').where('user_id', user.id).first()
      if (profile?.cv_path) files.push(profile.cv_path)

      // The rows go with the user; the shared CV copies are files.
      const shared = await trx
        .from('contact_requests')
        .where('candidate_id', user.id)
        .whereNotNull('shared_cv_path')
        .select('shared_cv_path')
      files.push(...shared.map((row) => row.shared_cv_path as string))

      const skills = await trx.from('candidate_skills').where('user_id', user.id).select('tag_id')
      skillTags.push(...skills.map((row) => row.tag_id as number))
      await queueRedactions(trx, user.id)
    }

    if (user.isEmployer) {
      const membership = await CompanyMember.query({ client: trx })
        .where('user_id', user.id)
        .preload('company')
        .first()
      leaves = membership?.companyId
      if (membership && !membership.company.isHouse) {
        const last = await isLastManager(membership.company, membership.id, trx)
        const others = await CompanyMember.query({ client: trx })
          .where('company_id', membership.companyId)
          .whereNot('id', membership.id)
        if (last && others.length > 0) {
          throw new DeletionRefused(
            'You are the only owner of your company. Make someone else owner first.'
          )
        }
        if (others.length === 0) {
          await trx
            .from('jobs')
            .where('company_id', membership.companyId)
            .where('status', 'published')
            .update({ status: 'closed', closed_at: DateTime.now().toJSDate() })
          await forgetOwnConnection(membership.companyId, trx)
          await closeProjectsOf(membership.companyId, trx)
          await endBilling(membership.companyId, trx)
        }
      }
    }

    if (await moneyOnItsWay(user.id, trx)) {
      throw new DeletionRefused(
        'Money for one of your invoices is still on its way to you. Wait until it is there, then delete your account. Your invoices show what is missing.'
      )
    }
    await forgetContractor(user.id, trx)
    await dropDraftsOf(user.id, trx)
    archives.push(...(await forgetExportsOf(user.id, trx)))
    await forgetJobsOf(user.id, trx)
    await trx.from('users').where('id', user.id).delete()
    await Tag.deleteUnused(skillTags, trx)
  })

  // Not awaited: a provider that is down must not hold up the deletion.
  if (user.isCandidate) inBackground('delete sessions at the provider', sendRedactions)

  if (signings.length) inBackground('cancel signings', () => cancelSessions(signings))

  if (leaves !== undefined) await releaseAbsentPeople(leaves)
  await deleteFiles(recordings)
  await deleteArchives(archives)
  for (const key of files) {
    try {
      await deleteCv(key)
    } catch (error) {
      logger.error({ err: error, key }, 'could not delete a cv file of a deleted account')
    }
  }
}
