import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Card, cx } from '~/components/ui'
import Pagination from '~/components/pagination'
import { EngagementBadge, OverLimit, period, type EngagementTerms } from '~/components/work'
import WorkTabs from '~/components/work_nav'
import { useMay } from '~/lib/use_may'
import { formatMinutes, formatMoney, formatRate } from '@domain/hourly_pay'
import { formatWeek } from '@domain/weeks'

export type CompanyEngagement = EngagementTerms & {
  name: string
  applicationId: number
  isOwn: boolean
  isGone: boolean
}

type Props = {
  waiting: Array<{
    id: number
    monday: string
    isCorrection: boolean
    minutes: number
    amount: number
    overLimit: number
    submittedAt: string
    currency: string
    title: string
    name: string
    isOwn: boolean
  }>
  ended: boolean
  engagements: CompanyEngagement[]
  meta: { currentPage: number; lastPage: number }
  worksHereToo: boolean
}

export default function EmployerWork(props: Props) {
  const may = useMay()
  const { waiting, ended, engagements, meta } = props
  const tab = (href: string, active: boolean, label: string) => (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cx(active ? 'font-medium text-brand-700' : 'text-slate-600 hover:underline')}
    >
      {label}
    </Link>
  )
  return (
    <AppLayout title="Work" wide>
      <h1 className="mb-2 text-2xl font-semibold">Work</h1>
      <p className="mb-6 text-sm text-slate-600">
        Contractors who are paid by the hour. They enter their time themselves and submit it once a
        week; you approve it or send it back.
        {props.worksHereToo ? (
          <>
            {' '}
            You are one of them:{' '}
            <Link href="/work" className="text-brand-700 underline">
              your own hours
            </Link>
            .
          </>
        ) : null}
      </p>
      <WorkTabs side="company" />

      <h2 className="mb-3 text-lg font-semibold">Waiting for you</h2>
      <Card className="mb-8 py-2">
        {waiting.length ? (
          <ul className="divide-y divide-slate-100">
            {waiting.map((week) => (
              <li
                key={week.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm"
              >
                <div className="min-w-0">
                  <Link
                    href={`/employer/work/weeks/${week.id}`}
                    className="font-medium break-words text-brand-700 hover:underline"
                  >
                    {week.name}, {formatWeek(week.monday)}
                  </Link>
                  <p className="break-words text-slate-600">
                    {week.title}
                    {week.isCorrection ? ' · correction of an approved week' : ''}
                    {week.isOwn ? ' · your own hours, for somebody else to approve' : ''}
                  </p>
                </div>
                <span className="flex items-center gap-2 tabular-nums">
                  <OverLimit minutes={week.overLimit} />
                  {formatMinutes(week.minutes, { sign: week.isCorrection })} h ·{' '}
                  {formatMoney(week.amount, week.currency)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-3 text-sm text-slate-600">No week waits for approval.</p>
        )}
      </Card>

      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">Who works for you</h2>
        <nav className="flex gap-4 text-sm" aria-label="Engagements">
          {tab('/employer/work', !ended, 'Now and soon')}
          {tab('/employer/work?show=ended', ended, 'Ended')}
        </nav>
      </div>
      <Card className="py-2">
        {engagements.length ? (
          <ul className="divide-y divide-slate-100">
            {engagements.map((engagement) => (
              <li
                key={engagement.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm"
              >
                <div className="min-w-0">
                  <Link
                    href={`/employer/work/${engagement.id}`}
                    className="font-medium break-words text-brand-700 hover:underline"
                  >
                    {engagement.name}
                  </Link>
                  <p className="break-words text-slate-600">
                    {engagement.title} · {period(engagement)}
                  </p>
                </div>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">
                    {formatRate(engagement.rate, engagement.currency)}
                  </span>
                  <EngagementBadge state={engagement.state} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-3 text-sm text-slate-600">
            {ended
              ? 'No engagement has ended.'
              : may('work.manage')
                ? 'Nobody yet. Open the application of somebody you hired to start an engagement.'
                : 'Nobody yet.'}
          </p>
        )}
      </Card>
      <Pagination
        {...meta}
        href={(page) => `/employer/work?${ended ? 'show=ended&' : ''}page=${page}`}
      />
    </AppLayout>
  )
}
