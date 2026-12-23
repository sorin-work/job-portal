import { Link, router } from '@inertiajs/react'
import { useRef, useState } from 'react'
import { Button, Card } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import { useMay } from '~/lib/use_may'
import {
  REWARD_LABELS,
  VISIT_DAYS,
  formatReward,
  formatStay,
  type ReferralProblem,
  type ReferralStatus,
  type RewardStatus,
  type RewardTerms,
} from '@domain/referrals'

const BADGES: Record<RewardStatus, string> = {
  waiting: 'pending',
  due: 'offer',
  not_due: 'ended',
  paid: 'accepted',
}

export function RewardBadge({ status }: { status: RewardStatus }) {
  return <StatusBadge status={BADGES[status]} label={REWARD_LABELS[status]} />
}

/** A link to send on by yourself; the app writes to nobody. */
export function CopyLink({ url, label }: { url: string; label: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(false)

  async function copy() {
    input.current?.select()
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      // Not allowed, or no https: the link is selected and can be copied by hand.
      setCopied(false)
    }
  }

  return (
    <div className="flex gap-2">
      <input
        ref={input}
        readOnly
        value={url}
        aria-label={label}
        onFocus={(e) => e.target.select()}
        className="block w-full min-w-0 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm"
      />
      <Button type="button" variant="secondary" onClick={copy}>
        <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
      </Button>
    </div>
  )
}

/** For the one who came through a link: what its owner gets to know. */
function WhatTheySee({ reward }: { reward: RewardTerms }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
      <li>
        They see how many people applied through their link. If it is only you, they can tell that
        you applied.
      </li>
      <li>
        If you are hired, they see that a reward is waiting, and after {formatStay(reward.stayDays)}{' '}
        whether you are still there.
      </li>
      <li>
        They do not see your name or anything from your application, and are not told if you are
        rejected or withdraw.
      </li>
    </ul>
  )
}

/* ------------------------------------------------------ the public advert */

export type AdvertReferral = {
  reward: RewardTerms
  /** The reader's own link. */
  link: string | null
  next: 'sign_in' | 'confirm' | null
  /** They came here through somebody else's. */
  arrived: boolean
}

export function ReferralCard(props: {
  referral: AdvertReferral | null
  path: string
  company: string
}) {
  const { referral, path, company } = props
  if (!referral) return null
  const { reward, link, next } = referral
  return (
    <>
      {referral.arrived ? (
        <Card>
          <h2 className="mb-2 font-semibold">You came through a referral link</h2>
          <p className="mb-3 text-sm text-slate-700">
            If you apply, you can say on the form if the person who sent it gets credit. Your
            browser remembers the link for {VISIT_DAYS} days in a cookie. Nobody is told that you
            opened it.
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => router.post(`${path}/referral/forget`, {}, { preserveScroll: true })}
          >
            Forget the link
          </Button>
        </Card>
      ) : null}
      <Card>
        <h2 className="mb-2 font-semibold">Know somebody who fits?</h2>
        <p className="mb-3 text-sm text-slate-700">
          {company} gives {formatReward(reward)} to whoever refers the person it hires, if that
          person is still there after {formatStay(reward.stayDays)}.
        </p>
        {link ? (
          <>
            <CopyLink url={link} label="Your personal link" />
            <p className="mt-2 text-sm">
              <Link href="/referrals" className="text-brand-700 underline">
                Your links and rewards
              </Link>
            </p>
          </>
        ) : next ? (
          <Link
            href={next === 'sign_in' ? `/login?next=${encodeURIComponent(path)}` : '/verify-email'}
            className="text-sm font-medium text-brand-700 underline"
          >
            {next === 'sign_in'
              ? 'Sign in to get your personal link'
              : 'Confirm your email address to get your personal link'}
          </Link>
        ) : (
          <>
            <p className="mb-3 text-xs text-slate-500">
              If somebody applies through your link, {company} sees your name, and your email
              address if it hires them. You see how many applied, not who.
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => router.post(`${path}/referral`, {}, { preserveScroll: true })}
            >
              Get your personal link
            </Button>
          </>
        )}
      </Card>
    </>
  )
}

/* --------------------------------------------------------- the applicant */

export type FormReferralData = { reward: RewardTerms; problem: ReferralProblem | null }

export function FormReferral(props: {
  company: string
  referral: FormReferralData | null
  value: boolean
  onChange: (value: boolean) => void
}) {
  const { company, referral, value } = props
  if (!referral) return null
  const { reward, problem } = referral

  if (problem) {
    const reason = {
      own: 'it looks like your own link',
      known: `${company} had been in touch with you before, or you had applied there`,
      unusable: 'the link does not count for this advert',
    }[problem]
    return (
      <Card>
        <h2 className="mb-2 font-semibold">You came through a referral link</h2>
        <p className="text-sm text-slate-700">
          Nobody gets credit for it, because {reason}. Your application says nothing about the link.
        </p>
      </Card>
    )
  }

  return (
    <Card className="space-y-3">
      <h2 className="font-semibold">You came through a referral link</h2>
      {value ? (
        <>
          <p className="text-sm text-slate-700">
            The person who sent it gets {formatReward(reward)} from {company} if you are hired and
            still there after {formatStay(reward.stayDays)}. {company} sees on your application who
            it was. It has no part in how you are compared with others.
          </p>
          <WhatTheySee reward={reward} />
          <p className="text-sm text-slate-700">
            You can leave this out. After sending you cannot change it.
          </p>
          <Button type="button" variant="secondary" onClick={() => props.onChange(false)}>
            Leave the referral out
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-700" role="status">
            The referral is left out. Nobody gets credit, and neither {company} nor the person who
            sent the link is told.
          </p>
          <Button type="button" variant="secondary" onClick={() => props.onChange(true)}>
            Put it back
          </Button>
        </>
      )}
    </Card>
  )
}

export type OwnReferralData = { reward: RewardTerms; hired: boolean }

/** On the candidate's own application. */
export function OwnReferral(props: { referral: OwnReferralData | null; company: string }) {
  if (!props.referral) return null
  const { reward, hired } = props.referral
  return (
    <Card>
      <h2 className="mb-2 font-semibold">You came through a referral link</h2>
      <p className="mb-2 text-sm text-slate-700">
        {props.company} sees who sent it, and promised them {formatReward(reward)}
        {hired
          ? ` if you are still there after ${formatStay(reward.stayDays)}.`
          : ` if you are hired and still there after ${formatStay(reward.stayDays)}.`}
      </p>
      <WhatTheySee reward={reward} />
    </Card>
  )
}

/* ----------------------------------------------------------- the company */

export type TeamReferral = { by: string | null; reward: RewardTerms; status: ReferralStatus }

export function ReferralNote(props: { referral: TeamReferral | null; invited: boolean }) {
  const may = useMay()
  if (!props.referral) return null
  const { by, reward, status } = props.referral
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Referral</h2>
      <p className="text-sm text-slate-700">
        {by ? `${by} referred this applicant.` : 'Referred by somebody who deleted their account.'}{' '}
        {by || status === 'paid'
          ? `You promised ${formatReward(reward)} if you hire them and they are still there after ${formatStay(reward.stayDays)}.`
          : 'There is nobody to pay a reward to.'}
      </p>
      {props.invited ? (
        <p className="mt-2 text-sm text-slate-700">
          They applied through the link before you invited them, so the referral counts.
        </p>
      ) : null}
      <p className="mt-2 text-xs text-slate-500">
        It is no part of the match and changes no order of applicants.
      </p>
      {status !== 'applied' ? (
        <p className="mt-3 flex items-center gap-3 text-sm">
          <RewardBadge status={status} />
          {may('rewards.manage') ? (
            <Link href="/employer/referrals" className="text-brand-700 underline">
              Referral rewards
            </Link>
          ) : null}
        </p>
      ) : null}
    </Card>
  )
}

/** On the form of an advert. */
export function ReferralSetup({ jobId }: { jobId: number }) {
  const may = useMay()
  if (!may('rewards.manage')) return null
  return (
    <Card>
      <h2 className="mb-1 text-sm font-semibold text-slate-700">Referral reward</h2>
      <p className="text-sm text-slate-600">
        You can promise a reward to whoever refers the person you hire.{' '}
        <Link href={`/employer/jobs/${jobId}/referral`} className="text-brand-700 underline">
          Set the reward
        </Link>
      </p>
    </Card>
  )
}

/** On the dashboard, once somebody was hired through a link. */
export function ReferralsToDo(props: { referrals: { toConfirm: number; toPay: number } | null }) {
  if (!props.referrals) return null
  const { toConfirm, toPay } = props.referrals
  const parts = [
    toConfirm ? `${toConfirm} to confirm` : null,
    toPay ? `${toPay} to pay` : null,
  ].filter(Boolean)
  return (
    <p className="mt-4 text-sm text-slate-700">
      Referral rewards: {parts.length ? parts.join(', ') : 'nothing to do now'}.{' '}
      <Link href="/employer/referrals" className="text-brand-700 underline">
        Open the list
      </Link>
    </p>
  )
}

/* ----------------------------------------------------------- the account */

export function ReferralsHint() {
  return (
    <Card className="mt-6">
      <h2 className="mb-2 text-lg font-semibold">Referrals</h2>
      <p className="text-sm text-slate-700">
        Some adverts have a reward for referring somebody.{' '}
        <Link href="/referrals" className="text-brand-700 underline">
          Your links and rewards
        </Link>
        . If you delete your account, your links stop working and rewards that are not paid yet end.
      </p>
    </Card>
  )
}
