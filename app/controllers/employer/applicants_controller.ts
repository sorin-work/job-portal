import type { HttpContext } from '@adonisjs/core/http'
import { parsePage } from '#domain/paging'
import { audit } from '#services/audit'
import { applyLabelFilter, labelsOn, parseLabelFilter } from '#services/label_service'
import db from '@adonisjs/lucid/services/db'
import Application from '#models/application'
import type Job from '#models/job'
import { cvUrl } from '#services/cv_links'
import { movesFrom, STAGES } from '#domain/pipeline'
import { MoveRefused, moveApplication } from '#services/pipeline_service'
import type { ApplicationStatus } from '#models/application'
import { summariseRatings } from '#domain/ratings'
import { escapeLike } from '#services/job_search_service'
import { toCsv } from '#domain/csv'
import { STAGE_LABELS } from '#domain/pipeline'
import { parseApplicantSort } from '#domain/matching'
import { slugify } from '#domain/slug'
import { matchApplication, pageByMatch } from '#services/match_service'
import { serializeProfileCopy } from '#presenters/profile_presenter'
import { applyAvailabilityFilter } from '#services/availability_filter'
import { serializeSharedPreferences } from '#presenters/availability_presenter'
import { hasAvailabilityFilter, parseAvailabilityFilter } from '#domain/availability'
import { identityProvider } from '#services/identity/registry'
import { identityBadgeFor } from '#services/identity/verification_service'
import { llmAvailable } from '#services/llm/index'
import { interviewForEmployer } from '#presenters/interview_presenter'
import { generalInterviewsForEmployer } from '#presenters/general_interview_presenter'
import { scorecardForEmployer } from '#presenters/scorecard_presenter'
import { invitationBehind } from '#presenters/contact_request_presenter'
import { referralForEmployer } from '#presenters/referral_presenter'
import { exerciseForEmployer } from '#presenters/exercise_presenter'
import { codeRunner } from '#services/code_runner/registry'
import { findAdvert, findApplication } from '#services/team_scope'
import { interviewersOf } from '#services/team_service'
import { applicantForInterviewer } from '#presenters/interviewer_presenter'
import { recordingsForEmployer } from '#presenters/recording_presenter'
import { talkForApplicant } from '#presenters/talk_presenter'
import { videoAnswersForEmployer } from '#presenters/video_answer_presenter'
import { projectsOfApplicant } from '#presenters/project_presenter'
import { offersForEmployer } from '#presenters/offer_presenter'
import { lookAgainForEmployer } from '#presenters/look_again_presenter'
import { engagementNote } from '#presenters/work_presenter'
import { formsForApplicant } from '#presenters/interview_form_presenter'
import { rejectionsForEmployer } from '#presenters/rejection_presenter'
import { readExplanation } from '#services/rejection_drafting'
import { labelBoxFor, labelsForList } from '#presenters/label_presenter'

/**
 * The applicants of one advert and one application in detail. Every query
 * starts from what the signed-in member reaches in their company.
 */
export default class ApplicantsController {
  async index({ inertia, params, request, company, membership }: HttpContext) {
    const job = await findAdvert({ company, membership }, params.id)

    const sort = parseApplicantSort(request.input('sort'))
    const page = parsePage(request.input('page'))
    const filtered = await applicantsAsked({ company, membership, request }, job)
    const { query, unfiltered, stage, q, availability, label } = filtered
    if (sort === 'rating') {
      query.orderByRaw(
        '(select avg(score) from application_ratings r where r.application_id = applications.id) desc nulls last'
      )
    }
    query.orderBy('created_at', 'desc').orderBy('id', 'desc')
    const ranked = sort === 'match' ? await pageByMatch(job, query, page, 50) : null
    const result = ranked ?? (await query.preload('ratings').paginate(page, 50))
    const applications = result.all()
    const leftOut = hasAvailabilityFilter(availability)
      ? Number((await unfiltered.count('* as total').first())!.$extras.total) - result.total
      : 0

    const labels = await labelsOn(
      'application_id',
      applications.map(({ id }) => id)
    )
    const counts = await db
      .from('applications')
      .where('job_id', job.id)
      .groupBy('status')
      .select('status')
      .count('* as total')

    return inertia.render('employer/applicants/index', {
      job: { id: job.id, title: job.title, status: job.status, path: job.path },
      interviewsAvailable: await llmAvailable('interview', { companyId: company.id }),
      exercisesAvailable: codeRunner() !== null,
      stage,
      sort,
      q,
      availability: { ...availability, leftOut },
      meta: { currentPage: result.currentPage, lastPage: result.lastPage },
      counts: Object.fromEntries(counts.map((row) => [row.status, Number(row.total)])),
      ranking: ranked?.ranking ?? null,
      labels: await labelsForList({ company, membership }, job.id, label),
      applications: applications.map((application) => ({
        id: application.id,
        name: application.candidateName,
        headline: application.candidateHeadline,
        status: application.status,
        createdAt: application.createdAt.toISO(),
        availableFrom: application.preferences?.availableFrom ?? null,
        hoursPerWeek: application.preferences?.hoursPerWeek ?? null,
        match: ranked?.matches.get(application.id) ?? null,
        rating: summariseRatings(application.ratings.map((r) => r.score)).average,
        labels: (labels.get(application.id) ?? []).map(({ id, name }) => ({ id, name })),
        canHaveLabels: application.status !== 'withdrawn' && application.anonymisedAt === null,
      })),
    })
  }

  async show({ inertia, params, company, membership, auth }: HttpContext) {
    const application = await findApplication({ company, membership }, params.id)
    if (!membership.may('applicants.whole')) {
      return inertia.render(
        'employer/applicants/conversation',
        await applicantForInterviewer(application, auth.user!)
      )
    }
    await application.load('answers', (q) => q.preload('question'))
    await application.load('history', (q) => q.preload('changedBy'))
    await application.load('notes', (q) => q.preload('author'))
    await application.load('ratings', (q) => q.preload('user'))
    await application.job.load('tags')

    return inertia.render('employer/applicants/show', {
      application: {
        id: application.id,
        status: application.status,
        name: application.candidateName,
        email: application.candidateEmail,
        phone: application.candidatePhone,
        headline: application.candidateHeadline,
        coverLetter: application.coverLetter,
        preferences: serializeSharedPreferences(application.preferences),
        createdAt: application.createdAt.toISO(),
        source: application.source,
        withdrawnAt: application.withdrawnAt?.toISO() ?? null,
        anonymised: application.anonymisedAt !== null,
        cv: application.cvPath
          ? { name: application.cvName ?? 'cv.pdf', url: cvUrl('application', application.id) }
          : null,
        profile: serializeProfileCopy(application),
        match: matchApplication(application.job, application),
        answers: application.answers
          .sort((a, b) => a.question.position - b.question.position)
          .map((answer) => ({ prompt: answer.question.prompt, answer: answer.answer })),
        identity: await identityBadgeFor(application.candidateId, application.candidateName),
        moves: movesFrom(application.status),
        notes: application.notes.map((note) => ({
          id: note.id,
          body: note.body,
          author: note.author?.fullName ?? 'Former member',
          mine: note.authorId === auth.user!.id,
          at: note.createdAt.toISO(),
        })),
        rating: {
          ...summariseRatings(application.ratings.map((r) => r.score)),
          mine: application.ratings.find((r) => r.userId === auth.user!.id)?.score ?? null,
          byMember: application.ratings.map((r) => ({ name: r.user.fullName, score: r.score })),
        },
        history: application.history.map((change) => ({
          id: change.id,
          from: change.fromStatus,
          to: change.toStatus,
          by:
            change.changedById === application.candidateId
              ? 'Candidate'
              : (change.changedBy?.fullName ?? 'Former member'),
          at: change.createdAt.toISO(),
        })),
      },
      job: {
        id: application.job.id,
        title: application.job.title,
        salaryPeriod: application.job.salaryPeriod,
        asksIdentity: application.job.asksIdentity && identityProvider() !== null,
      },
      interviews: await interviewForEmployer(application),
      recordings: await recordingsForEmployer(application.id),
      videoAnswers: await videoAnswersForEmployer(application),
      projects: membership.may('projects.manage') ? await projectsOfApplicant(application.id) : [],
      talk: await talkForApplicant(application),
      scorecard: await scorecardForEmployer(application),
      lookAgain: await lookAgainForEmployer(application, auth.user!.id),
      invitation: await invitationBehind(application.id),
      generalInterviews: await generalInterviewsForEmployer(application, company.id),
      exercise: await exerciseForEmployer(application),
      referral: await referralForEmployer(application),
      offers: await offersForEmployer(application),
      work: await engagementNote(application),
      interviewForms: await formsForApplicant(application, auth.user!),
      labels: await labelBoxFor({ company, membership }, { applicationId: application.id }),
      rejections: await rejectionsForEmployer(application, auth.user!, company),
      interviewers: membership.may('applicants.assign')
        ? await interviewersOf(company.id, application.id)
        : [],
    })
  }

  async export(ctx: HttpContext) {
    return exportApplicants(ctx)
  }

  async move(ctx: HttpContext) {
    const { params, request, response, company, auth, session } = ctx
    const application = await findApplication(ctx, params.id)
    const to = String(request.input('status')) as ApplicationStatus
    const explanation = to === 'rejected' ? await readExplanation(ctx) : undefined
    let from: ApplicationStatus
    try {
      from = await moveApplication(application, to, auth.user!, company, explanation)
    } catch (error) {
      if (error instanceof MoveRefused) {
        session.flash('error', error.message)
        return response.redirect().back()
      }
      throw error
    }
    await audit(ctx, 'application.move', {
      companyId: company.id,
      subject: { type: 'application', id: application.id },
      meta: { job: application.jobId, from, to },
    })
    session.flash('success', `${application.candidateName} moved to ${to}.`)
    return response.redirect().back()
  }
}

/**
 * The applicants of an advert that an address asks for: by stage, name, label
 * and availability. The page and the file read it the same way. `unfiltered`
 * is the same without the availability, to say how many that left out.
 */
async function applicantsAsked(
  { company, membership, request }: Pick<HttpContext, 'company' | 'membership' | 'request'>,
  job: Job
) {
  const stage = request.input('stage')
  const query = Application.query().where('job_id', job.id)
  if ([...STAGES, 'withdrawn'].includes(stage)) query.where('status', stage)
  const q = String(request.input('q', '') ?? '')
    .trim()
    .slice(0, 120)
  if (q) query.whereRaw("candidate_name ILIKE ? ESCAPE '\\'", [`%${escapeLike(q)}%`])
  const label = await parseLabelFilter({ company, membership }, request.input('label'))
  applyLabelFilter(query, label)
  const availability = parseAvailabilityFilter(request.qs())
  const unfiltered = query.clone()
  applyAvailabilityFilter(query, availability)
  return { query, unfiltered, stage: stage ?? null, q, availability, label }
}

/**
 * The applicants of one advert as CSV, all of them or those the list is
 * filtered to: contact details, stage, dates and the team's average rating, start
 * date and hours. No CVs, cover letters, labels, notes or forms about talks, and no
 * minimum pay even where it is shared; those stay in the app. No match either: a file with a bare number would be passed on
 * without the reasons.
 */
export async function exportApplicants(ctx: HttpContext) {
  const { params, response, company } = ctx
  const job = await findAdvert(ctx, params.id)
  const { query } = await applicantsAsked(ctx, job)
  const applications = await query.preload('ratings').orderBy('created_at', 'asc')

  const csv = toCsv(
    [
      'Name',
      'Email',
      'Phone',
      'Headline',
      'Stage',
      'Applied',
      'Team rating',
      'Can start',
      'Hours per week',
    ],
    applications.map((a) => [
      a.candidateName,
      a.candidateEmail,
      a.candidatePhone,
      a.candidateHeadline,
      STAGE_LABELS[a.status],
      a.createdAt.toISODate(),
      summariseRatings(a.ratings.map((r) => r.score)).average,
      a.preferences?.availableFrom,
      a.preferences?.hoursPerWeek,
    ])
  )
  await audit(ctx, 'application.export', {
    companyId: company.id,
    subject: { type: 'job', id: job.id },
    meta: { rows: applications.length },
  })
  response.header('content-type', 'text/csv; charset=utf-8')
  response.header(
    'content-disposition',
    `attachment; filename="applicants-${slugify(job.title)}.csv"`
  )
  response.header('cache-control', 'private, no-store')
  return csv
}
