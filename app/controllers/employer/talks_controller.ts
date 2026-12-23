import type { HttpContext } from '@adonisjs/core/http'
import type { AuditAction } from '#domain/audit'
import { readPlace, readTimes, type TalkPlace, type TypedTime } from '#domain/talk'
import { talkForTeam } from '#presenters/talk_presenter'
import { audit } from '#services/audit'
import {
  TalkRefused,
  cancelTalk,
  findTalkForCompany,
  offerTalk,
  offerTimes,
  updateTalk,
  withdrawTime,
} from '#services/talk_service'
import { findApplication } from '#services/team_scope'
import {
  readTalkForm,
  talkDetailsValidator,
  talkTimesValidator,
  talkValidator,
} from '#validators/talk'

/** The employer's side of a talk: offer times, change what is agreed, cancel. */
export default class TalksController {
  async show({ inertia, params, company, membership, auth, response }: HttpContext) {
    const application = await findApplication({ company, membership }, params.id)
    // The emails lead here. An interviewer finds the talk with the applicant.
    if (!membership.may('applicants.whole')) {
      return response.redirect().toPath(`/employer/applications/${application.id}`)
    }
    return inertia.render('employer/applicants/talk', {
      application: {
        id: application.id,
        name: application.candidateName,
        job: { id: application.job.id, title: application.job.title },
      },
      ...(await talkForTeam(application, auth.user!)),
    })
  }

  async store(ctx: HttpContext) {
    const { params, session } = ctx
    const application = await findApplication(ctx, params.id)
    const data = await readTalkForm(ctx, talkValidator)
    if (!data) return this.#back(ctx, application.id)
    const times = this.#times(ctx, data.times, data.zone)
    const place = this.#place(ctx, data.placeKind, data.place)
    if (!times || !place) return this.#back(ctx, application.id)
    return this.#answer(ctx, application.id, 'talk.offer', application.jobId, async () => {
      await offerTalk(application.id, {
        times,
        zone: data.zone,
        minutes: data.minutes,
        placeKind: data.placeKind,
        place,
        people: data.people,
        message: data.message ?? null,
      })
      session.flash('success', `${application.candidateName} gets an email and picks a time.`)
    })
  }

  async update(ctx: HttpContext) {
    const { params, session } = ctx
    const { id, application } = await findTalkForCompany(ctx, params.id)
    const data = await readTalkForm(ctx, talkDetailsValidator)
    if (!data) return this.#back(ctx, application.id)
    const place = this.#place(ctx, data.placeKind, data.place)
    if (!place) return this.#back(ctx, application.id)
    return this.#answer(ctx, application.id, 'talk.update', application.jobId, async () => {
      const { placeKind, people, message } = data
      await updateTalk(id, { placeKind, place, people, message: message ?? null })
      session.flash('success', 'Saved. If a time is booked, everybody it concerns gets an email.')
    })
  }

  async addTimes(ctx: HttpContext) {
    const { params, session } = ctx
    const { id, application } = await findTalkForCompany(ctx, params.id)
    const data = await readTalkForm(ctx, talkTimesValidator)
    if (!data) return this.#back(ctx, application.id)
    const times = this.#times(ctx, data.times, data.zone)
    if (!times) return this.#back(ctx, application.id)
    return this.#answer(ctx, application.id, 'talk.times', application.jobId, async () => {
      const insteadOf = data.insteadOf ?? null
      const { moved } = await offerTimes(id, { times, zone: data.zone, insteadOf })
      const name = application.candidateName
      session.flash(
        'success',
        moved
          ? `The booked time is given up. ${name} is asked to pick another one.`
          : `${name} gets an email about the new times.`
      )
    })
  }

  async withdrawTime(ctx: HttpContext) {
    const { params } = ctx
    const { id, application } = await findTalkForCompany(ctx, params.id)
    return this.#answer(ctx, application.id, 'talk.time_withdraw', application.jobId, () =>
      withdrawTime(id, Number(params.slotId))
    )
  }

  async cancel(ctx: HttpContext) {
    const { params, session } = ctx
    const { id, application } = await findTalkForCompany(ctx, params.id)
    return this.#answer(ctx, application.id, 'talk.cancel', application.jobId, async () => {
      await cancelTalk(id, 'team')
      session.flash('success', `The talk is cancelled. ${application.candidateName} is told.`)
    })
  }

  /** The moments that were typed, or null after saying at each row what is wrong. */
  #times({ session }: HttpContext, typed: TypedTime[], zone: string): Date[] | null {
    const { times, problems } = readTimes(typed, zone, new Date())
    if (!problems.size) return times
    session.flashErrors(
      Object.fromEntries([...problems].map(([index, problem]) => [`times.${index}`, problem]))
    )
    return null
  }

  #place({ session }: HttpContext, kind: TalkPlace, typed: string): string | null {
    const read = readPlace(kind, typed)
    if ('place' in read) return read.place
    session.flashErrors({ place: read.problem })
    return null
  }

  async #answer(
    ctx: HttpContext,
    applicationId: number,
    action: AuditAction,
    job: number,
    work: () => Promise<void>
  ) {
    try {
      await work()
      await audit(ctx, action, {
        companyId: ctx.company.id,
        subject: { type: 'application', id: applicationId },
        meta: { job },
      })
    } catch (error) {
      if (!(error instanceof TalkRefused)) throw error
      ctx.session.flash('error', error.message)
    }
    return this.#back(ctx, applicationId)
  }

  #back({ response }: HttpContext, applicationId: number) {
    return response.redirect().toPath(`/employer/applications/${applicationId}/talk`)
  }
}
