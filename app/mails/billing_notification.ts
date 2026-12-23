import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import BillingAccount from '#models/billing_account'
import Company from '#models/company'
import { graceEnd, isLive, isUnpaid } from '#domain/plans'
import { allowance } from '#services/billing/allowance'
import { billing } from '#services/billing/registry'
import { mailAddressesOf } from '#services/company_people'
import { absoluteUrl } from '#services/links'
import { QueuedMail } from '#services/mail_queue'

export type BillingNews = 'payment_failed' | 'ended' | 'interviews_held'

const SUBJECTS: Record<BillingNews, (company: string) => string> = {
  payment_failed: (company) => `The payment for the plan of ${company} has failed`,
  ended: (company) => `The plan of ${company} has ended`,
  interviews_held: (company) => `New applicants of ${company} get no interview for now`,
}

type Details = {
  /** What it is called now, or null when it is not in the settings any more. */
  plan: string | null
  graceEndsOn: string | null
  why: string | null
}

/** Tells the owners what has changed about the plan without a click of theirs. */
export default class BillingNotification extends QueuedMail {
  readonly queueName = 'billing'
  subject: string

  constructor(
    private to: string[],
    private company: Pick<Company, 'id' | 'name'>,
    private news: BillingNews,
    private details: Details
  ) {
    super()
    this.subject = SUBJECTS[news](company.name)
  }

  toQueue() {
    return { companyId: this.company.id, news: this.news }
  }

  /** Null when it is not so any more, or there is nobody to tell. */
  static async about(companyId: number, news: BillingNews, trx?: TransactionClientContract) {
    const inUse = billing()
    const options = trx ? { client: trx } : undefined
    const company = await Company.find(companyId, options)
    if (!inUse || !company) return null
    const { provider, plans } = inUse
    const account = await BillingAccount.query(options)
      .where({ company_id: companyId, provider: provider.name, test: provider.test })
      .first()

    let why: string | null = null
    if (news === 'interviews_held') {
      const answer = await allowance(companyId, 'interviews')
      if (answer.allowed) return null
      why = answer.why
    } else if (news === 'payment_failed') {
      if (!account || !isUnpaid(account.status)) return null
    } else if (isLive(account?.status ?? null)) return null

    const owners = await mailAddressesOf(companyId, 'adverts', 'company', {
      needs: 'plan.manage',
      trx,
    })
    if (!owners.length) return null
    return new BillingNotification(owners, company, news, {
      plan: plans.paid.find(({ key }) => key === account?.plan)?.name ?? null,
      graceEndsOn: account?.unpaidSince ? dayText(graceEnd(account.unpaidSince.toJSDate())) : null,
      why,
    })
  }

  static fromQueue({ companyId, news }: { companyId: number; news: BillingNews }) {
    return BillingNotification.about(companyId, news)
  }

  prepare() {
    const data = {
      ...this.details,
      company: this.company.name,
      news: this.news,
      url: absoluteUrl('/employer/billing'),
    }
    this.message
      .to(this.to[0])
      .bcc(this.to.slice(1))
      .htmlView('emails/billing', data)
      .textView('emails/billing_text', data)
  }
}

/** "5 January 2027" */
function dayText(date: Date) {
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}
