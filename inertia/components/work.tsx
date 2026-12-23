import { Link } from '@inertiajs/react'
import { Card } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import { useMay } from '~/lib/use_may'
import {
  ENGAGEMENT_LABELS,
  TIMESHEET_LABELS,
  type EngagementState,
  type RateFrom,
  type TimesheetStatus,
} from '@domain/engagements'
import { formatCalendarDate } from '@domain/availability'
import { formatMinutes, formatMoney, formatRate } from '@domain/hourly_pay'
import { formatDay, formatWeek } from '@domain/weeks'

export type EngagementTerms = {
  id: number
  title: string
  state: EngagementState
  currency: string
  rate: number
  nextRate: RateFrom | null
  weeklyLimitMinutes: number
  startsOn: string
  endsOn: string | null
}

export type WeekSummary = {
  monday: string
  sheetId: number | null
  status: TimesheetStatus | null
  minutes: number | null
  amount: number | null
  overLimit: number
  corrected: boolean
  correction: { status: TimesheetStatus; sheetId: number } | null
}

export type SheetDetail = {
  id: number
  version: number
  status: TimesheetStatus
  correction: number
  monday: string
  days: Array<{ day: string; minutes: number; note: string | null; rate: number; before: number }>
  minutes: number | null
  amount: number | null
  lines: Array<{ minutes: number; rate: number; amount: number }>
  overLimit: number
  weeklyLimitMinutes: number
  correctionReason: string | null
  returnReason: string | null
  submittedAt: string | null
  approvedAt: string | null
}

export function EngagementBadge(props: { state: EngagementState }) {
  return <StatusBadge status={props.state} label={ENGAGEMENT_LABELS[props.state]} />
}

export function period({ startsOn, endsOn }: { startsOn: string; endsOn: string | null }) {
  return endsOn
    ? `${formatCalendarDate(startsOn)} to ${formatCalendarDate(endsOn)}`
    : `From ${formatCalendarDate(startsOn)}, no end date`
}

export function Terms({ engagement }: { engagement: EngagementTerms }) {
  const { currency, rate, nextRate, weeklyLimitMinutes } = engagement
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-3">
      <div>
        <dt className="text-slate-500">Rate</dt>
        <dd>{formatRate(rate, currency)}</dd>
        {nextRate ? (
          <dd className="text-xs text-slate-500">
            {formatMoney(nextRate.rate, currency)} from {formatCalendarDate(nextRate.from)}
          </dd>
        ) : null}
      </div>
      <div>
        <dt className="text-slate-500">Weekly limit</dt>
        <dd>{formatMinutes(weeklyLimitMinutes)} hours</dd>
      </div>
      <div>
        <dt className="text-slate-500">Dates</dt>
        <dd>{period(engagement)}</dd>
      </div>
    </dl>
  )
}

export function OverLimit(props: { minutes: number }) {
  if (props.minutes <= 0) return null
  return (
    <span className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
      {formatMinutes(props.minutes)} above the limit
    </span>
  )
}

/** One line per week. `href` is null for a week that cannot be opened. */
export function WeekList(props: {
  weeks: WeekSummary[]
  currency: string
  href: (week: WeekSummary) => string | null
  nothing: string
}) {
  return (
    <ul className="divide-y divide-slate-100">
      {props.weeks.map((week) => {
        const href = props.href(week)
        return (
          <li
            key={week.monday}
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm"
          >
            {href ? (
              <Link href={href} className="font-medium text-brand-700 hover:underline">
                {formatWeek(week.monday)}
              </Link>
            ) : (
              <span className="text-slate-700">{formatWeek(week.monday)}</span>
            )}
            <span className="flex flex-wrap items-center gap-2">
              {week.minutes ? (
                <>
                  <OverLimit minutes={week.overLimit} />
                  <span className="tabular-nums">
                    {formatMinutes(week.minutes)} h
                    {week.amount !== null ? ` · ${formatMoney(week.amount, props.currency)}` : ''}
                  </span>
                </>
              ) : null}
              {week.corrected ? <span className="text-xs text-slate-500">corrected</span> : null}
              {week.status ? (
                <StatusBadge status={week.status} label={TIMESHEET_LABELS[week.status]} />
              ) : (
                <span className="text-xs text-slate-500">{props.nothing}</span>
              )}
              {week.correction ? (
                <StatusBadge
                  status={week.correction.status}
                  label={`Correction: ${TIMESHEET_LABELS[week.correction.status].toLowerCase()}`}
                />
              ) : null}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** The days of a sheet, or for a correction what changes on them, and the sum. */
export function SheetTable({ sheet, currency }: { sheet: SheetDetail; currency: string }) {
  const isCorrection = sheet.correction > 0
  const manyRates = new Set(sheet.days.map((day) => day.rate)).size > 1
  const cell = 'py-2 pr-4 align-top'
  const number = `${cell} text-right tabular-nums`
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 text-left text-slate-500">
          <tr>
            <th className={cell}>Day</th>
            {isCorrection ? (
              <>
                <th className={number}>Approved</th>
                <th className={number}>Should be</th>
                <th className={number}>Difference</th>
              </>
            ) : (
              <th className={number}>Time</th>
            )}
            {manyRates ? <th className={number}>Rate</th> : null}
            {isCorrection ? null : <th className={cell}>Note</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {sheet.days.map((day) => (
            <tr key={day.day}>
              <td className={cell}>{formatDay(day.day)}</td>
              {isCorrection ? (
                <>
                  <td className={number}>{formatMinutes(day.before)}</td>
                  <td className={number}>{formatMinutes(day.before + day.minutes)}</td>
                  <td className={number}>{formatMinutes(day.minutes, { sign: true })}</td>
                </>
              ) : (
                <td className={number}>{formatMinutes(day.minutes)}</td>
              )}
              {manyRates ? <td className={number}>{formatMoney(day.rate, currency)}</td> : null}
              {isCorrection ? null : (
                <td className={`${cell} break-words whitespace-pre-line`}>{day.note}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
        {sheet.lines.length > 1
          ? sheet.lines.map((line) => (
              <div key={line.rate} className="flex justify-between gap-4 text-slate-600">
                <dt>
                  {formatMinutes(line.minutes)} hours at {formatMoney(line.rate, currency)}
                </dt>
                <dd className="tabular-nums">{formatMoney(line.amount, currency)}</dd>
              </div>
            ))
          : null}
        <div className="flex justify-between gap-4 font-medium">
          <dt>
            {formatMinutes(sheet.minutes ?? 0, { sign: isCorrection })} hours{' '}
            <OverLimit minutes={sheet.overLimit} />
          </dt>
          <dd className="tabular-nums">{formatMoney(sheet.amount ?? 0, currency)}</dd>
        </div>
      </dl>
    </div>
  )
}

export function Reason(props: { title: string; text: string | null }) {
  if (!props.text) return null
  return (
    <div className="border-l-4 border-slate-200 pl-3 text-sm">
      <p className="font-medium text-slate-700">{props.title}</p>
      <p className="break-words whitespace-pre-line">{props.text}</p>
    </div>
  )
}

type Note = {
  engagement: {
    id: number
    title: string
    state: EngagementState
    startsOn: string
    endsOn: string | null
  } | null
  canStart: boolean
}

/** On an application: the engagement that came of it, or the way to start one. */
export function EngagementNote(props: {
  side: 'contractor' | 'company'
  applicationId: number
  work: Note
}) {
  const { engagement } = props.work
  const may = useMay()
  const canStart = props.work.canStart && may('work.manage')
  const isCompany = props.side === 'company'
  if (!engagement && !(isCompany && canStart)) return null
  const another = isCompany && canStart && (!engagement || engagement.endsOn !== null)
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Work</h2>
      {engagement ? (
        <div className="space-y-1 text-sm">
          <p>
            <Link
              href={isCompany ? `/employer/work/${engagement.id}` : `/work/${engagement.id}`}
              className="font-medium text-brand-700 underline"
            >
              {engagement.title}
            </Link>{' '}
            <EngagementBadge state={engagement.state} />
          </p>
          <p className="text-slate-600">{period(engagement)}</p>
        </div>
      ) : (
        <p className="text-sm text-slate-600">
          For a contractor who is paid by the hour: set the rate and the dates, and approve their
          hours every week.
        </p>
      )}
      {another ? (
        <p className="mt-3 text-sm">
          <Link
            href={`/employer/work/new?application=${props.applicationId}`}
            className="font-medium text-brand-700 underline"
          >
            {engagement ? 'Start another engagement' : 'Start an engagement'}
          </Link>
        </p>
      ) : null}
    </Card>
  )
}

export type EngagementNoteData = Note
