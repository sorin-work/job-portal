import AuditLog from '#models/audit_log'
import Engagement from '#models/engagement'
import Offer from '#models/offer'
import Timesheet from '#models/timesheet'
import { advertsOf, applicantsOf, type Team } from '#services/team_scope'

/**
 * The audit log of a company as somebody may read it. Whoever does not see the
 * whole company gets what happened to the adverts and applicants they reach.
 * Entries about anything else, or about nothing in particular, are left out
 * rather than guessed at; so is a kind of record this list does not know.
 */
export function activityOf(team: Team) {
  const query = AuditLog.query().where('company_id', team.company.id)
  if (team.membership.reach === 'company') return query

  const applicants = () => applicantsOf(team).select('applications.id')
  const engagements = () => Engagement.query().whereIn('application_id', applicants()).select('id')
  return query.where((any) => {
    any
      .where((q) =>
        q.where('subject_type', 'job').whereIn('subject_id', advertsOf(team).select('jobs.id'))
      )
      .orWhere((q) => q.where('subject_type', 'application').whereIn('subject_id', applicants()))
      .orWhere((q) =>
        q
          .where('subject_type', 'offer')
          .whereIn('subject_id', Offer.query().whereIn('application_id', applicants()).select('id'))
      )
      .orWhere((q) => q.where('subject_type', 'engagement').whereIn('subject_id', engagements()))
      .orWhere((q) =>
        q
          .where('subject_type', 'timesheet')
          .whereIn(
            'subject_id',
            Timesheet.query().whereIn('engagement_id', engagements()).select('id')
          )
      )
  })
}
