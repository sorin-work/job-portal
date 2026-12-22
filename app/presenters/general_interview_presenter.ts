import Application from '#models/application'
import type GeneralInterviewGuide from '#models/general_interview_guide'
import type Interview from '#models/interview'
import {
  GENERAL_FIELDS,
  GENERAL_FIELD_LABELS,
  counts,
  isValid,
  validUntil,
  type GeneralField,
} from '#domain/general_interview'
import { DEFAULT_GENERAL_GUIDES } from '#domain/general_guides'
import { TERMS_WITH_SIGNALS } from '#domain/interview'
import { isActive } from '#domain/pipeline'
import { transcriptByTopic } from '#presenters/interview_presenter'
import { generalScorecardForEmployer } from '#presenters/scorecard_presenter'
import {
  attachedFields,
  generalInterviewsOf,
  shownOn,
  validInterviews,
} from '#services/general_interview_service'

/* ----------------------------------------------------- for the candidate */

/** What the interview page needs to know beyond any other interview, or null. */
export async function generalForCandidate(interview: Interview) {
  const { field, candidateId, status, endReason, messages } = interview
  if (!field || !candidateId) return null
  const answers = messages.filter((message) => message.role === 'candidate').length
  const { byField } = await generalInterviewsOf(candidateId)
  const { current } = byField.get(field)!
  const applications = await attachedApplications(candidateId, field)
  return {
    field,
    /** There is an earlier one that this one takes the place of. */
    replaces: current !== null && current.id !== interview.id,
    shownOn: applications.length,
    counts: counts({ status, endReason, answers }),
  }
}

/** The candidate's applications that a field is attached to. */
async function attachedApplications(userId: number, field: GeneralField) {
  return Application.query()
    .where('candidate_id', userId)
    .whereIn('id', (q) =>
      q.from('application_general_interviews').where('field', field).select('application_id')
    )
    .preload('job', (q) => q.preload('company'))
    .orderBy('created_at', 'desc')
}

const dates = (interview: Interview) => {
  const finishedAt = interview.finishedAt!.toJSDate()
  return {
    finishedAt: finishedAt.toISOString(),
    validUntil: validUntil(finishedAt).toISOString(),
    valid: isValid(finishedAt, new Date()),
  }
}

/** /profile/interviews: a row per field that is offered or was taken. */
export async function generalOverview(userId: number) {
  const { offered, byField } = await generalInterviewsOf(userId)
  const rows = []
  for (const field of GENERAL_FIELDS) {
    const { current, open, broken, retakeFrom } = byField.get(field)!
    if (!offered.includes(field) && !current && !broken && open?.status !== 'active') continue
    const applications = await attachedApplications(userId, field)
    rows.push({
      field,
      label: GENERAL_FIELD_LABELS[field],
      offered: offered.includes(field),
      current: current ? { id: current.id, ...dates(current) } : null,
      // One that was only opened says nothing: it starts with the consent.
      running: open?.status === 'active' ? { id: open.id } : null,
      broken: broken ? { id: broken.id, technical: broken.endReason === 'technical' } : null,
      retakeFrom: retakeFrom?.toISOString() ?? null,
      applications: applications.map((application) => ({
        id: application.id,
        job: application.job.title,
        company: application.job.company.name,
      })),
    })
  }
  return rows
}

/** A line for the profile: null when there is nothing to take and nothing taken. */
export async function generalSummary(userId: number) {
  const rows = await generalOverview(userId)
  if (rows.length === 0) return null
  return {
    valid: rows.filter((row) => row.current?.valid).map((row) => row.label),
    running: rows.some((row) => row.running),
  }
}

/** What can go with a new application. */
export async function attachableChoices(userId: number) {
  const valid = await validInterviews(userId)
  return valid.map((interview) => ({
    field: interview.field!,
    label: GENERAL_FIELD_LABELS[interview.field!],
    ...dates(interview),
  }))
}

/** On the candidate's page of an application: what is attached, and what could be. */
export async function attachmentsForCandidate(application: Application) {
  const attached = await attachedFields(application.id)
  const { byField } = await generalInterviewsOf(application.candidateId!)
  const interviews = await shownOn(application)
  const shown = interviews.map((interview) => interview.field)
  return GENERAL_FIELDS.flatMap((field) => {
    const { current } = byField.get(field)!
    const isAttached = attached.includes(field)
    if (!current) return []
    const when = dates(current)
    if (!isAttached && !(when.valid && isActive(application.status))) return []
    return {
      field,
      label: GENERAL_FIELD_LABELS[field],
      ...when,
      attached: isAttached,
      /** Attached, and the team can read it right now. */
      shown: shown.includes(field),
    }
  })
}

/* ----------------------------------------------------------- for the team */

/**
 * The general interviews on the page of an applicant, each with its scores.
 * Whoever calls this has checked the company. Nothing here hints at another
 * attempt or at another company.
 */
export async function generalInterviewsForEmployer(application: Application, companyId: number) {
  const out = []
  for (const interview of await shownOn(application)) {
    const { finishedAt, valid } = dates(interview)
    out.push({
      id: interview.id,
      label: GENERAL_FIELD_LABELS[interview.field!],
      finishedAt,
      valid,
      endReason: interview.endReason!,
      minutesUsed: Math.ceil(interview.secondsUsed / 60),
      minutes: interview.guide!.minutes,
      model: interview.model,
      topics: await transcriptByTopic(interview),
      records: interview.termsVersion >= TERMS_WITH_SIGNALS,
      scorecard: await generalScorecardForEmployer({ interviewId: interview.id, companyId }),
    })
  }
  return out
}

/* ------------------------------------------------------------ for admins */

export function guideForAdmin(field: GeneralField, versions: GeneralInterviewGuide[]) {
  const [latest] = versions
  return {
    field,
    label: GENERAL_FIELD_LABELS[field],
    version: latest?.version ?? 0,
    guide: {
      ...(latest?.copy() ?? DEFAULT_GENERAL_GUIDES[field]),
      enabled: latest?.enabled ?? false,
    },
    versions: versions.map((row) => ({
      version: row.version,
      at: row.createdAt.toISO()!,
      by: row.createdBy?.fullName ?? 'Former admin',
      ...row.copy(),
    })),
  }
}
