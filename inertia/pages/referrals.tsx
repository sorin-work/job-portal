import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { CopyLink, RewardBadge } from '~/components/referrals'
import { Card } from '~/components/ui'
import {
  LINKS_PER_ACCOUNT,
  formatReward,
  formatStay,
  type RewardStatus,
  type RewardTerms,
} from '@domain/referrals'

type Row = {
  title: string
  company: string
  path: string | null
  isOpen: boolean
  url: string
  reward: RewardTerms | null
  applied: number
  rewards: Array<{ status: RewardStatus; reward: RewardTerms; count: number }>
}

const MEANING: Record<RewardStatus, (days: string) => string> = {
  waiting: (days) => `Hired. The company confirms after ${days}.`,
  due: () => 'Still there. The company pays you directly.',
  paid: () => 'The company says that it has paid you.',
  not_due: () => 'The person did not stay long enough.',
}

function LinkCard({ row }: { row: Row }) {
  return (
    <Card>
      <h2 className="font-semibold break-words">
        {row.path ? (
          <Link href={row.path} className="hover:underline">
            {row.title}
          </Link>
        ) : (
          row.title
        )}
      </h2>
      <p className="mb-3 text-sm break-words text-slate-600">{row.company}</p>
      {!row.isOpen ? (
        <p className="text-sm text-slate-700">
          This advert takes no applications at the moment, so the link does nothing now.
        </p>
      ) : !row.reward ? (
        <p className="text-sm text-slate-700">
          The company took the reward back. The link still leads to the advert, but nobody new
          counts.
        </p>
      ) : (
        <>
          <p className="mb-2 text-sm text-slate-700">
            {formatReward(row.reward)} if the person is hired and still there after{' '}
            {formatStay(row.reward.stayDays)}.
          </p>
          <CopyLink url={row.url} label={`Your link to ${row.title}`} />
        </>
      )}
      <p className="mt-4 text-sm font-medium">
        {row.applied === 0
          ? 'Nobody has applied through it so far.'
          : row.applied === 1
            ? '1 person applied through it.'
            : `${row.applied} people applied through it.`}
      </p>
      {row.rewards.length ? (
        <ul className="mt-2 space-y-2 text-sm">
          {row.rewards.map((line, index) => (
            <li key={index} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <RewardBadge status={line.status} />
              <span className="font-medium">
                {line.count > 1 ? `${line.count} × ` : ''}
                {formatReward(line.reward)}
              </span>
              <span className="text-slate-600">
                {MEANING[line.status](formatStay(line.reward.stayDays))}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  )
}

export default function Referrals({ links }: { links: Row[] }) {
  return (
    <AppLayout title="Referrals">
      <h1 className="mb-2 text-2xl font-semibold">Referrals</h1>
      <div className="mb-6 space-y-2 text-sm text-slate-700">
        <p>
          Your personal links to adverts with a reward. Send them to people who fit; we send nothing
          for you. You can have links to {LINKS_PER_ACCOUNT} open adverts.
        </p>
        <p>
          An application is private. You see how many people applied through your link and what
          became of a reward, but not who, and not whether somebody was rejected. Whoever applies is
          told that you see this.
        </p>
        <details>
          <summary className="cursor-pointer font-medium">Who does not count</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>you yourself, also with another account</li>
            <li>people who had applied to that company or were in touch with it here before</li>
            <li>people who opened somebody else's link to the advert first</li>
            <li>people who chose to leave the referral out</li>
            <li>anybody, if you work for that company</li>
          </ul>
        </details>
        <p>
          The reward is a promise of the company, which pays it itself. This site only keeps a
          record. What the advert promised on the day somebody applied is what counts.
        </p>
      </div>
      {links.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            You have no links yet. An advert with a reward says so on its page, and you can get one
            there.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {links.map((row) => (
            <LinkCard key={row.url} row={row} />
          ))}
        </div>
      )}
    </AppLayout>
  )
}
