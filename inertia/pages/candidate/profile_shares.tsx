import { Link, router } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { CopyLink } from '~/components/referrals'
import { Card } from '~/components/ui'
import { formatCalendarDate } from '@domain/availability'
import { SHARE_LIMITS, describeChoice, type ShareChoice } from '@domain/shared_profile'

type Share = {
  id: number
  name: string
  shows: ShareChoice
  line: string | null
  endsOn: string
  visits: number
  url: string | null
  ended: string | null
}

const opened = (visits: number) =>
  visits === 0 ? 'Not opened so far.' : visits === 1 ? 'Opened once.' : `Opened ${visits} times.`

function WorkingShare({ share }: { share: Share }) {
  function end() {
    if (confirm(`End the link "${share.name}"? It cannot be switched on again.`)) {
      router.post(`/profile/shared/${share.id}/end`, {}, { preserveScroll: true })
    }
  }
  return (
    <Card>
      <h2 className="font-semibold break-words">{share.name}</h2>
      <p className="mb-3 text-sm text-slate-600">
        Works until {formatCalendarDate(share.endsOn)}. {opened(share.visits)}
      </p>
      {share.url ? (
        <CopyLink url={share.url} label={`The link "${share.name}"`} />
      ) : (
        <p className="text-sm text-slate-700">
          The address cannot be shown any more, but it still works for those who have it. End this
          link and make another one if you need to send it again.
        </p>
      )}
      <p className="mt-3 text-sm break-words text-slate-700">
        Shows: {describeChoice(share.shows)}
        {share.line ? ' · A line of your own' : ''}
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <Link
          href={`/profile/shared/${share.id}`}
          className="font-medium text-brand-700 hover:underline"
        >
          Change it
          <span className="sr-only">: {share.name}</span>
        </Link>
        {share.url ? (
          <a
            href={share.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-brand-700 hover:underline"
          >
            Open it
            <span className="sr-only">: {share.name}, in a new tab</span>
          </a>
        ) : null}
        <button type="button" onClick={end} className="font-medium text-red-700 hover:underline">
          End it now
          <span className="sr-only">: {share.name}</span>
        </button>
      </div>
    </Card>
  )
}

export default function ProfileShares({ shares }: { shares: Share[] }) {
  const working = shares.filter((share) => !share.ended)
  const over = shares.filter((share) => share.ended)
  const full = working.length >= SHARE_LIMITS.live
  return (
    <AppLayout title="Links to your profile">
      <Link href="/profile" className="text-sm text-brand-700 hover:underline">
        Your profile
      </Link>
      <h1 className="mb-2 text-2xl font-semibold">Links to your profile</h1>
      <div className="mb-6 space-y-2 text-sm text-slate-700">
        <p>
          Show a part of your profile to somebody who is not on this site. Whoever has the link can
          open it without an account, and can pass it on. Search engines are told to leave it out.
        </p>
        <p>
          The page follows your profile: what you change there is on it at once. Your email, phone,
          CV, minimum pay, interviews, scores and applications are never on it.
        </p>
        <p>A page that somebody printed or copied stays with them after the link has ended.</p>
      </div>
      {full ? (
        <p className="mb-6 text-sm text-slate-700">
          You have {SHARE_LIMITS.live} links, which is the limit. End one to make another.
        </p>
      ) : (
        <p className="mb-6">
          <Link
            href="/profile/shared/new"
            className="inline-block rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            New link
          </Link>
        </p>
      )}
      <div className="space-y-4">
        {working.map((share) => (
          <WorkingShare key={share.id} share={share} />
        ))}
      </div>
      {working.length ? (
        <details className="mt-6 text-sm text-slate-700">
          <summary className="cursor-pointer font-medium">What is counted</summary>
          <p className="mt-2">
            How often a page was opened, and nothing else: not who, from where or when. The same
            person counts again each time. You do not count while you are signed in here. Chat
            programs that open a link to show a preview do not count if they say what they are; some
            programs that check links in emails do not, and they count.
          </p>
        </details>
      ) : null}
      {over.length ? (
        <section className="mt-8">
          <h2 className="mb-2 text-lg font-semibold">Ended</h2>
          <Card>
            <ul className="divide-y divide-slate-100 text-sm">
              {over.map((share) => (
                <li key={share.id} className="py-2 first:pt-0 last:pb-0">
                  <span className="font-medium break-words">{share.name}</span>{' '}
                  <span className="text-slate-600">
                    {share.ended === 'ran_out'
                      ? `Ran out after ${formatCalendarDate(share.endsOn)}.`
                      : `You ended it on ${formatCalendarDate(share.ended!)}.`}{' '}
                    {opened(share.visits)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          <p className="mt-2 text-xs text-slate-500">
            They are deleted from this list {SHARE_LIMITS.keepDays} days after their end.
          </p>
        </section>
      ) : null}
    </AppLayout>
  )
}
