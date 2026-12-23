import { Link, router, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, Select, TextInput } from '~/components/ui'
import { CURRENCIES } from '@domain/job_options'
import { REWARD_AMOUNT, STAY_DAYS, type RewardTerms } from '@domain/referrals'

type Props = {
  job: { id: number; title: string }
  offer: RewardTerms | null
  currency: string
  referred: number
}

export default function ReferralOfferPage({ job, offer, currency, referred }: Props) {
  const url = `/employer/jobs/${job.id}/referral`
  const form = useForm({
    amount: offer ? String(offer.amount) : '',
    currency: offer?.currency ?? currency,
    stayDays: String(offer?.stayDays ?? STAY_DAYS.default),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.put(url, { preserveScroll: true })
  }

  return (
    <AppLayout title={`Referral reward: ${job.title}`}>
      <Link
        href={`/employer/jobs/${job.id}/edit`}
        className="text-sm text-brand-700 hover:underline"
      >
        {job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Referral reward</h1>
      <div className="mt-1 mb-6 space-y-2 text-sm text-slate-600">
        <p>
          With a reward, everybody who is signed in can get a personal link to this advert and send
          it to somebody who fits. If you hire a person who came through it and they are still with
          you after the time you set, you owe the reward to whoever sent the link. We ask you by
          email when the time is over.
        </p>
        <p>
          The advert shows the reward to everybody. You pay it yourself; this site only keeps a
          record. Nobody gets credit for people you knew already from an application or a request,
          and nobody of your team for anybody.
        </p>
      </div>

      <form onSubmit={submit} className="space-y-6">
        <Card className="grid gap-4 md:grid-cols-3">
          <Field label="Amount" name="amount" error={form.errors.amount}>
            <TextInput
              name="amount"
              type="number"
              min={REWARD_AMOUNT.min}
              max={REWARD_AMOUNT.max}
              step={1}
              value={form.data.amount}
              onChange={(e) => form.setData('amount', e.target.value)}
              required
            />
          </Field>
          <Field label="Currency" name="currency" error={form.errors.currency}>
            <Select
              name="currency"
              value={form.data.currency}
              onChange={(e) => form.setData('currency', e.target.value)}
            >
              {CURRENCIES.map((code) => (
                <option key={code}>{code}</option>
              ))}
            </Select>
          </Field>
          <Field
            label="Days the person has to stay"
            name="stayDays"
            error={form.errors.stayDays}
            hint="Counted from the day you move them to Hired."
          >
            <TextInput
              name="stayDays"
              type="number"
              min={STAY_DAYS.min}
              max={STAY_DAYS.max}
              step={1}
              value={form.data.stayDays}
              onChange={(e) => form.setData('stayDays', e.target.value)}
              required
            />
          </Field>
        </Card>
        <p className="text-sm text-slate-600">
          {referred > 0
            ? `${referred === 1 ? '1 applicant' : `${referred} applicants`} came through a link so far. What the advert promised when they applied stays, whatever you change here. `
            : 'A change counts for people who apply after it. '}
          A copy of the advert starts without a reward.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button disabled={form.processing}>{offer ? 'Save changes' : 'Offer this reward'}</Button>
          {offer ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (confirm('Take the reward off this advert?')) {
                  router.delete(url, { preserveScroll: true })
                }
              }}
            >
              Remove the reward
            </Button>
          ) : null}
        </div>
      </form>
      <p className="mt-6 text-sm">
        <Link href="/employer/referrals" className="text-brand-700 underline">
          Rewards for people you hired
        </Link>
      </p>
    </AppLayout>
  )
}
