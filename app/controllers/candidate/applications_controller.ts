import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import Job from '#models/job'
import Application, { type ApplicationStatus } from '#models/application'
import ApplicationStatusChange from '#models/application_status_change'
import CandidateProfile from '#models/candidate_profile'
import CandidatePreference from '#models/candidate_preference'
import {
  serializeOwnPreferences,
  serializeSharedPreferences,
} from '#presenters/availability_presenter'
import { toAnswers } from '#validators/work_preferences'
import { sharedPreferences } from '#domain/availability'
import { applicationValidator } from '#validators/application'
import { parseJobRef } from '#domain/job_ref'
import { checkAnswers } from '#domain/screening'
import { cleanPdfName } from '#domain/pdf'
import { serializeProfileCopy } from '#presenters/profile_presenter'
import { CvRejected, copyCv, deleteCv, storeCv } from '#services/cv_storage'
import { cvUrl } from '#services/cv_links'
import { DateTime } from 'luxon'
import mail from '@adonisjs/mail/services/main'
import { mailAddressesOf } from '#services/company_people'
import ApplicationWithdrawnNotification from '#mails/application_withdrawn_notification'
import { STAGE_LABELS, isActive } from '#domain/pipeline'
import { identityOf } from '#services/identity/verification_service'
import { interviewLinkForCandidate, waitingInterviews } from '#presenters/interview_presenter'
import { talkLinkForCandidate, talksAhead } from '#presenters/talk_presenter'
import { closeTalk } from '#services/talk_service'
import { videoLinkForCandidate, waitingVideoRequests } from '#presenters/video_answer_presenter'
import { recordApplicationEvent } from '#services/webhook_service'
import { inviteOnApplying } from '#services/interview_service'
import { announceApplication, insertApplication } from '#services/application_service'
import { attachTo, attachable } from '#services/general_interview_service'
import { attachableChoices, attachmentsForCandidate } from '#presenters/general_interview_presenter'
import { referralForCandidate, referralOnForm } from '#presenters/referral_presenter'
import { forgetReferral } from '#services/referral_cookie'
import { creditReferral } from '#services/referral_service'
import { cameFromSite, forgetFromSite, storeSource } from '#services/embedded_jobs'
import { caseLinkForCandidate } from '#presenters/case_presenter'
import { exerciseLinkForCandidate } from '#presenters/exercise_presenter'
import { placeOnApplication, placesOfCandidate } from '#presenters/project_presenter'
import { placesAfterWithdrawal } from '#services/project_places'
import { offerLinkForCandidate } from '#presenters/offer_presenter'
import { endOffersWithApplication } from '#services/offer_service'
import { judgementLinkForCandidate } from '#presenters/look_again_presenter'
import { engagementNote } from '#presenters/work_presenter'
import { rejectionForCandidate } from '#presenters/rejection_presenter'

export default class ApplicationsController {
  async index({ inertia, auth }: HttpContext) {
    const applications = await Application.query()
      .where('candidate_id', auth.user!.id)
      .preload('job', (q) => q.preload('company'))
      .orderBy('created_at', 'desc')
    const active = applications.filter((row) => isActive(row.status)).map((row) => row.id)
    const interviews = await waitingInterviews(active)
    const videoRequests = await waitingVideoRequests(active)
    const talks = await talksAhead(applications.map((row) => row.id))

    return inertia.render('candidate/applications', {
      places: await placesOfCandidate(auth.user!.id),
      applications: applications.map((application) => ({
        id: application.id,
        status: application.status,
        createdAt: application.createdAt.toISO(),
        interviewId: interviews.get(application.id) ?? null,
        videoRequestId: videoRequests.get(application.id) ?? null,
        talk: talks.get(application.id) ?? null,
        job: {
          title: application.job.title,
          path: application.job.path,
          company: application.job.company.name,
          client: application.job.client,
          isOpen: application.job.isOpen,
        },
      })),
    })
  }

  /**
   * What the candidate sees of their application: what they sent and the
   * stage it is in, with dates. Notes and ratings stay with the company.
   */
  async show({ inertia, params, auth }: HttpContext) {
    const application = await Application.query()
      .where('id', Number(params.id) || 0)
      .where('candidate_id', auth.user!.id)
      .preload('job', (q) => q.preload('company'))
      .preload('answers', (q) => q.preload('question'))
      .preload('history')
      .firstOrFail()

    return inertia.render('candidate/application', {
      application: {
        id: application.id,
        status: application.status,
        statusLabel: STAGE_LABELS[application.status],
        createdAt: application.createdAt.toISO(),
        coverLetter: application.coverLetter,
        preferences: serializeSharedPreferences(application.preferences),
        cv: application.cvPath
          ? { name: application.cvName ?? 'cv.pdf', url: cvUrl('application', application.id) }
          : null,
        profile: serializeProfileCopy(application),
        answers: application.answers
          .sort((a, b) => a.question.position - b.question.position)
          .map((answer) => ({ prompt: answer.question.prompt, answer: answer.answer })),
        history: application.history
          // "Reviewing" is internal to the employer; candidates see the steps
          // that concern them.
          .filter((change) => change.toStatus !== 'reviewing')
          .map((change) => ({
            id: change.id,
            label: STAGE_LABELS[change.toStatus],
            at: change.createdAt.toISO(),
          })),
        canWithdraw: !['hired', 'rejected', 'withdrawn'].includes(application.status),
        job: {
          title: application.job.title,
          path: application.job.path,
          company: application.job.company.name,
          client: application.job.client,
        },
      },
      interview: await interviewLinkForCandidate(application),
      judgement: await judgementLinkForCandidate(application),
      generalInterviews: await attachmentsForCandidate(application),
      exercise: await exerciseLinkForCandidate(application),
      writtenCase: await caseLinkForCandidate(application),
      videoRequest: await videoLinkForCandidate(application),
      referral: await referralForCandidate(application),
      source: application.source,
      place: await placeOnApplication(application.id),
      offer: await offerLinkForCandidate(application),
      talk: await talkLinkForCandidate(application),
      work: await engagementNote(application),
      rejection: await rejectionForCandidate(application),
    })
  }

  async withdraw({ params, auth, response, session }: HttpContext) {
    const application = await Application.query()
      .where('id', Number(params.id) || 0)
      .where('candidate_id', auth.user!.id)
      .firstOrFail()

    if (!isActive(application.status)) {
      session.flash('error', 'This application cannot be withdrawn any more.')
      return response.redirect().back()
    }

    await application.load('job')
    const team = await mailAddressesOf(application.job.companyId, 'applications', {
      applicationId: application.id,
    })

    const withdrawn = await db.transaction(async (trx) => {
      // Read again under the lock: somebody may be hiring or rejecting them now.
      const row = await trx
        .from('applications')
        .where('id', application.id)
        .forUpdate()
        .select('status')
        .first()
      if (!isActive(row.status)) return false
      await endOffersWithApplication(application.id, trx)
      const from: ApplicationStatus = row.status
      application.useTransaction(trx)
      application.status = 'withdrawn'
      application.withdrawnAt = DateTime.now()
      await application.save()
      await ApplicationStatusChange.create(
        {
          applicationId: application.id,
          fromStatus: from,
          toStatus: 'withdrawn',
          changedById: auth.user!.id,
        },
        { client: trx }
      )
      await placesAfterWithdrawal(application.id, trx)
      await recordApplicationEvent('application.withdrawn', application.id, trx)
      await closeTalk(application.id, 'withdrawn', trx)
      if (team.length) {
        await mail.sendLater(
          new ApplicationWithdrawnNotification(team, application.job, application.id),
          { client: trx }
        )
      }
      return true
    })
    if (!withdrawn) {
      session.flash('error', 'This application cannot be withdrawn any more.')
      return response.redirect().back()
    }

    session.flash(
      'success',
      'Your application is withdrawn. The employer can see that you withdrew.'
    )
    return response.redirect().back()
  }

  async create(ctx: HttpContext) {
    const { inertia, params, auth, response, session } = ctx
    const job = await this.openJob(params.ref)
    if (!job) return response.notFound()

    const existing = await Application.query()
      .where('job_id', job.id)
      .where('candidate_id', auth.user!.id)
      .first()
    if (existing) {
      session.flash('success', 'You applied for this job already.')
      return response.redirect('/applications')
    }

    const profile = await CandidateProfile.find(auth.user!.id)
    const identity = await identityOf(auth.user!.id)
    return inertia.render('jobs/apply', {
      job: {
        id: job.id,
        title: job.title,
        path: job.path,
        company: job.company.name,
        isHouse: job.company.isHouse,
        client: job.client,
        salary: {
          min: job.salaryMin,
          max: job.salaryMax,
          currency: job.salaryCurrency,
          period: job.salaryPeriod,
        },
        questions: job.questions.map((q) => ({
          id: q.id,
          prompt: q.prompt,
          kind: q.kind,
          required: q.required,
        })),
      },
      identity: identity ? { asked: job.asksIdentity, verified: identity.badge !== null } : null,
      profileComplete: !!(profile?.headline && profile?.phone),
      profileCv: profile?.cvPath
        ? { name: profile.cvName, url: cvUrl('profile', auth.user!.id) }
        : null,
      preferences: serializeOwnPreferences(await CandidatePreference.find(auth.user!.id)).answers,
      generalInterviews: await attachableChoices(auth.user!.id),
      referral: await referralOnForm(ctx, job),
      fromSite: cameFromSite(ctx, job.id),
    })
  }

  async store(ctx: HttpContext) {
    const { request, params, auth, response, session } = ctx
    const user = auth.getUserOrFail()
    const job = await this.openJob(params.ref)
    if (!job) {
      session.flash('error', 'This advert does not take applications any more.')
      return response.redirect('/jobs')
    }

    const data = await request.validateUsing(applicationValidator)
    const { answers, errors } = checkAnswers(
      job.questions.map((q) => ({
        id: q.id,
        prompt: q.prompt,
        kind: q.kind,
        required: q.required,
      })),
      request.input('answers')
    )

    const profile = await CandidateProfile.find(user.id)
    const useProfileCv = !data.cv && data.useProfileCv !== false && !!profile?.cvPath
    if (!data.cv && !useProfileCv) {
      errors.cv = 'Attach your CV as a PDF.'
    }
    const chosen = data.generalInterviews ?? []
    const attached = await attachable(user.id, chosen)
    if (attached.length < chosen.length) {
      errors.generalInterviews = 'An interview you ticked is not valid any more. Please untick it.'
    }
    if (Object.keys(errors).length) {
      session.flashErrors(errors)
      return response.redirect().back()
    }

    const already = await Application.query()
      .where('job_id', job.id)
      .where('candidate_id', user.id)
      .first()
    if (already) {
      session.flash('success', 'You applied for this job already.')
      return response.redirect('/applications')
    }

    let cv: { key: string; name: string }
    try {
      if (data.cv) {
        const stored = await storeCv(data.cv)
        cv = { key: stored.key, name: cleanPdfName(data.cv.clientName) }
      } else {
        cv = { key: await copyCv(profile!.cvPath!), name: profile!.cvName ?? 'cv.pdf' }
      }
    } catch (error) {
      if (error instanceof CvRejected) {
        session.flashErrors({ cv: error.message })
        return response.redirect().back()
      }
      throw error
    }

    let applicationId = 0
    try {
      await db.transaction(async (trx) => {
        // The account first, as everywhere: somebody may be saying yes to an
        // invitation for the same advert, and the two would wait for each other.
        await trx.from('users').where('id', user.id).forUpdate().select('id')
        const interviews = await attachable(user.id, chosen, trx)
        const application = await insertApplication(
          user,
          {
            jobId: job.id,
            profile,
            phone: profile?.phone ?? null,
            cv,
            coverLetter: data.coverLetter ?? null,
            preferences: data.preferences ? sharedPreferences(toAnswers(data.preferences)) : null,
            answers,
          },
          trx
        )
        applicationId = application.id
        await attachTo(application.id, interviews, trx)
        await creditReferral(ctx, application, job, trx)
        await storeSource(ctx, application)
      })
    } catch (error) {
      await deleteCv(cv.key)
      // A second request that raced this one hits the unique index.
      if ((error as { code?: string }).code === '23505') {
        session.flash('success', 'You applied for this job already.')
        return response.redirect('/applications')
      }
      throw error
    }

    forgetReferral(ctx, job.id)
    forgetFromSite(ctx, job.id)
    await announceApplication(applicationId, job, user)
    const invited = await inviteOnApplying(await Application.findOrFail(applicationId))
    session.flash(
      'success',
      invited
        ? `Your application to ${job.company.name} is sent. Next comes a written interview: the invitation is in your email and on the application.`
        : `Your application to ${job.company.name} is sent.`
    )
    return response.redirect('/applications')
  }

  private async openJob(ref: string) {
    const parsed = parseJobRef(ref)
    if (!parsed) return null
    const job = await Job.query()
      .withScopes((scopes) => scopes.listed())
      .where('jobs.id', parsed.id)
      .preload('company')
      .preload('questions')
      .first()
    return job
  }
}
