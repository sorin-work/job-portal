import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import Pagination from '~/components/pagination'
import { RewardBadge } from '~/components/referrals'
import { Button, Card } from '~/components/ui'
import { formatReward, formatStay, type RewardStatus, type RewardTerms } from '@domain/referrals'

type Row = {
  id: number
  status: RewardStatus
  reward: RewardTerms
  applicant: string
  applicationId: number
  job: { id: number; title: string }
  referrer: { name: string; email: string } | null
  hiredAt: string
  confirmFrom: string
  timeIsOver: boolean
  answeredAt: string | null
  answeredBy: string | null
  paidAt: string | null
  paidBy: string | null
}

type Props = { rewards: Row[]; meta: { currentPage: number; lastPage: number } }

const day = (iso: string) => new Date(iso).toLocaleDateString()
const by = (name: string | null) => (name ? ` by ${name}` : '')

function whatHappened(row: Row) {
  const { status, answeredAt, paidAt } = row
  if (status === 'paid') return `Marked as paid on ${day(paidAt!)}${by(row.paidBy)}.`
  if (!row.referrer) return 'The person who referred deleted their account, so nothing is due.'
  if (status === 'due') return `Confirmed on ${day(answeredAt!)}${by(row.answeredBy)}.`
  if (status === 'not_due') {
    return `Did not stay long enough, noted on ${day(answeredAt!)}${by(row.answeredBy)}.`
  }
  return row.timeIsOver
    ? `The ${formatStay(row.reward.stayDays)} are over. Are they still with you?`
    : `You can confirm this from ${day(row.confirmFrom)}.`
}

function Reward({ row }: { row: Row }) {
  const send = (path: string, data: Record<string, string>, question: string) => {
    if (confirm(question)) {
      router.post(`/employer/referrals/${row.id}/${path}`, data, { preserveScroll: true })
    }
  }
  const reward = formatReward(row.reward)
  const open = row.referrer !== null && row.status !== 'paid'

  return (
    <li className="space-y-2 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium break-words">
            {reward} for {row.referrer?.name ?? 'a deleted account'}
          </p>
          {row.referrer ? (
            <a href={`mailto:${row.referrer.email}`} className="text-sm text-brand-700 underline">
              {row.referrer.email}
            </a>
          ) : null}
        </div>
        <RewardBadge status={row.status} />
      </div>
      <p className="text-sm break-words text-slate-600">
        Referred{' '}
        <Link
          href={`/employer/applications/${row.applicationId}`}
          className="text-brand-700 underline"
        >
          {row.applicant}
        </Link>
        , {row.job.title}, hired on {day(row.hiredAt)}
      </p>
      <p className="text-sm text-slate-800">{whatHappened(row)}</p>
      {open ? (
        <div className="flex flex-wrap gap-2">
          {row.status !== 'due' && row.timeIsOver ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                send(
                  'answer',
                  { answer: 'stayed' },
                  `${row.applicant} is still with you, so ${reward} is due to ${row.referrer!.name}?`
                )
              }
            >
              Still with us
            </Button>
          ) : null}
          {row.status !== 'not_due' ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                send(
                  'answer',
                  { answer: 'left' },
                  `${row.applicant} left before the ${formatStay(row.reward.stayDays)} were over, so no reward is due?`
                )
              }
            >
              Left before that
            </Button>
          ) : null}
          {row.status === 'due' ? (
            <Button
              type="button"
              onClick={() =>
                send(
                  'paid',
                  {},
                  `Mark ${reward} to ${row.referrer!.name} as paid? This cannot be changed later.`
                )
              }
            >
              Mark as paid
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

export default function CompanyReferrals({ rewards, meta }: Props) {
  return (
    <AppLayout title="Referral rewards">
      <h1 className="mb-2 text-2xl font-semibold">Referral rewards</h1>
      <p className="mb-6 text-sm text-slate-600">
        What you promised for people you hired through a referral link. You pay outside this site
        and note it here. The person who referred sees the state of the reward. If somebody started
        later than the day you moved them to Hired, answer when the time is really over.
      </p>
      <Card className="p-0">
        {rewards.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-600">
            You have not hired anybody through a referral link so far.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rewards.map((row) => (
              <Reward key={row.id} row={row} />
            ))}
          </ul>
        )}
      </Card>
      <Pagination
        currentPage={meta.currentPage}
        lastPage={meta.lastPage}
        href={(page) => `/employer/referrals?page=${page}`}
      />
    </AppLayout>
  )
}
