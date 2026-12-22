import { DateTime } from 'luxon'
import db from '@adonisjs/lucid/services/db'
import logger from '@adonisjs/core/services/logger'
import User from '#models/user'
import CompanyMember from '#models/company_member'
import { deleteCv } from '#services/cv_storage'
import { inBackground } from '#services/identity/background'
import { queueRedactions, sendRedactions } from '#services/identity/redaction_service'

export class DeletionRefused extends Error {}

export const ANONYMOUS_NAME = 'Deleted candidate'

/**
 * Deletes an account.
 *
 * Candidates: every application stays as an anonymous row, so the company's
 * counts and history still add up, but the name, contact details, headline,
 * cover letter, answers and CV are removed. Profile, saved jobs and alerts
 * go with the account, and so do identity checks, which the provider is
 * asked to delete as well. Notes and ratings the company wrote are kept; they
 * are the company's records (see the roadmap).
 *
 * Employers: the company stays with its other members. The last owner of a
 * company with other members has to hand over first. If nobody is left,
 * published adverts are closed so they stop taking applications.
 */
export async function deleteAccount(user: User) {
  if (user.isAdmin) {
    throw new DeletionRefused('Admin accounts are removed by another admin, not from here.')
  }

  const files: string[] = []

  await db.transaction(async (trx) => {
    if (user.isCandidate) {
      const applications = await trx
        .from('applications')
        .where('candidate_id', user.id)
        .select('id', 'cv_path')
      const ids = applications.map((row) => row.id as number)
      files.push(
        ...(applications.map((row) => row.cv_path as string | null).filter((p) => !!p) as string[])
      )

      if (ids.length) {
        await trx.from('application_answers').whereIn('application_id', ids).delete()
        await trx.from('applications').whereIn('id', ids).update({
          candidate_id: null,
          candidate_name: ANONYMOUS_NAME,
          candidate_email: null,
          candidate_phone: null,
          candidate_headline: null,
          cover_letter: null,
          cv_path: null,
          cv_name: null,
          anonymised_at: DateTime.now().toJSDate(),
          updated_at: DateTime.now().toJSDate(),
        })
      }

      const profile = await trx.from('candidate_profiles').where('user_id', user.id).first()
      if (profile?.cv_path) files.push(profile.cv_path)

      await queueRedactions(trx, user.id)
    }

    if (user.isEmployer) {
      const membership = await CompanyMember.query({ client: trx })
        .where('user_id', user.id)
        .first()
      if (membership) {
        const others = await CompanyMember.query({ client: trx })
          .where('company_id', membership.companyId)
          .whereNot('id', membership.id)
        if (membership.isOwner && others.length > 0 && !others.some((m) => m.isOwner)) {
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
        }
      }
    }

    await trx.from('users').where('id', user.id).delete()
  })

  // Not awaited: a provider that is down must not hold up the deletion.
  if (user.isCandidate) inBackground('delete sessions at the provider', sendRedactions)

  for (const key of files) {
    try {
      await deleteCv(key)
    } catch (error) {
      logger.error({ err: error, key }, 'could not delete a cv file of a deleted account')
    }
  }
}
