import type { HttpContext } from '@adonisjs/core/http'
import Job from '#models/job'
import ReferralOffer from '#models/referral_offer'
import { parsePage } from '#domain/paging'
import { formatReward } from '#domain/referrals'
import { referredApplicants, serializeReward } from '#presenters/referral_presenter'
import { audit } from '#services/audit'
import { ReferralRefused, answerStay, markPaid, rewardsOf } from '#services/referral_service'
import { referralOfferValidator, stayAnswerValidator } from '#validators/referral'
import type Referral from '#models/referral'

/** The reward of an advert, and what the company owes for the people it hired. */
export default class ReferralsController {
  async edit({ inertia, params, company }: HttpContext) {
    const job = await findJob(company.id, params.id)
    const offer = await ReferralOffer.find(job.id)
    return inertia.render('employer/jobs/referral', {
      job: { id: job.id, title: job.title },
      offer: offer && {
        amount: offer.amount,
        currency: offer.currency,
        stayDays: offer.stayDays,
      },
      currency: job.salaryCurrency ?? 'EUR',
      referred: await referredApplicants(job.id),
    })
  }

  async update(ctx: HttpContext) {
    const { params, request, response, company, session } = ctx
    const job = await findJob(company.id, params.id)
    const { amount, currency, stayDays } = await request.validateUsing(referralOfferValidator)
    await ReferralOffer.updateOrCreate({ jobId: job.id }, { amount, currency, stayDays })
    await audit(ctx, 'referral.offer', {
      companyId: company.id,
      subject: { type: 'job', id: job.id },
      meta: { title: job.title, reward: formatReward({ amount, currency }), days: stayDays },
    })
    session.flash('success', 'Reward saved. It counts for everybody who applies from now on.')
    return response.redirect().toPath(`/employer/jobs/${job.id}/referral`)
  }

  async destroy(ctx: HttpContext) {
    const { params, response, company, session } = ctx
    const job = await findJob(company.id, params.id)
    const removed = await ReferralOffer.query().where('job_id', job.id).delete()
    if (Number(removed)) {
      await audit(ctx, 'referral.offer_remove', {
        companyId: company.id,
        subject: { type: 'job', id: job.id },
        meta: { title: job.title },
      })
    }
    session.flash('success', 'No reward any more. What you promised for earlier applicants stays.')
    return response.redirect().toPath(`/employer/jobs/${job.id}/referral`)
  }

  async index({ inertia, request, company }: HttpContext) {
    const rewards = await rewardsOf(company.id)
      .preload('application', (q) => q.preload('job'))
      .preload('link', (q) => q.preload('user'))
      .preload('answeredBy')
      .preload('paidBy')
      // What needs somebody first: to confirm, to pay, still waiting, done.
      .orderByRaw(
        `case
          when status = 'waiting' and confirm_from <= now() and link_id is not null then 0
          when status = 'due' then 1
          when status = 'waiting' then 2
          else 3
        end`
      )
      .orderBy('confirm_from')
      .orderBy('id')
      .paginate(parsePage(request.input('page')), 50)
    return inertia.render('employer/referrals', {
      rewards: rewards.all().map(serializeReward),
      meta: { currentPage: rewards.currentPage, lastPage: rewards.lastPage },
    })
  }

  async answer(ctx: HttpContext) {
    const { params, request, company, auth } = ctx
    const { answer } = await request.validateUsing(stayAnswerValidator)
    return this.change(
      ctx,
      answer === 'stayed' ? 'referral.stayed' : 'referral.left',
      () => answerStay(company.id, Number(params.id), answer, auth.user!),
      answer === 'stayed' ? 'The reward is due.' : 'Noted. The reward is not due.'
    )
  }

  async pay(ctx: HttpContext) {
    const { params, company, auth } = ctx
    return this.change(
      ctx,
      'referral.paid',
      () => markPaid(company.id, Number(params.id), auth.user!),
      'Marked as paid.'
    )
  }

  private async change(
    ctx: HttpContext,
    action: 'referral.stayed' | 'referral.left' | 'referral.paid',
    work: () => Promise<{ referral: Referral; changed: boolean }>,
    message: string
  ) {
    const { response, company, session } = ctx
    try {
      const { referral, changed } = await work()
      if (changed) {
        await audit(ctx, action, {
          companyId: company.id,
          subject: { type: 'application', id: referral.applicationId! },
          meta: { reward: formatReward(referral), days: referral.stayDays },
        })
      }
      session.flash('success', message)
    } catch (error) {
      if (!(error instanceof ReferralRefused)) throw error
      session.flash('error', error.message)
    }
    return response.redirect().back()
  }
}

function findJob(companyId: number, id: unknown) {
  return Job.query()
    .where('company_id', companyId)
    .where('id', Number(id) || 0)
    .firstOrFail()
}
