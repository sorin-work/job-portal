import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select } from '~/components/ui'
import Pagination from '~/components/pagination'
import {
  EngagementBadge,
  Terms,
  WeekList,
  type EngagementTerms,
  type WeekSummary,
} from '~/components/work'
import { formatCalendarDate, formatTimeZone } from '@domain/availability'
import type { RateFrom } from '@domain/engagements'
import { formatRate } from '@domain/hourly_pay'
import { companyWithClient } from '@domain/house'

type Props = {
  engagement: EngagementTerms & { company: string; client: string | null }
  rates: RateFrom[]
  timeZone: string
  timeZones: string[]
  nobodyThere: boolean
  weeks: WeekSummary[]
  meta: { currentPage: number; lastPage: number }
}

function TimeZoneForm(props: { id: number; timeZone: string; timeZones: string[] }) {
  const form = useForm({ timeZone: props.timeZone })
  function submit(event: FormEvent) {
    event.preventDefault()
    form.put(`/work/${props.id}/time-zone`, { preserveScroll: true })
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <Field
        label="Your time zone"
        name="timeZone"
        error={form.errors.timeZone}
        hint="A week is over when Sunday is over here. The company does not see this."
      >
        <Select
          name="timeZone"
          value={form.data.timeZone}
          onChange={(e) => form.setData('timeZone', e.target.value)}
        >
          {props.timeZones.map((zone) => (
            <option key={zone} value={zone}>
              {formatTimeZone(zone)}
            </option>
          ))}
        </Select>
      </Field>
      <Button
        variant="secondary"
        disabled={form.processing || form.data.timeZone === props.timeZone}
      >
        Save time zone
      </Button>
    </form>
  )
}

export default function WorkEngagement(props: Props) {
  const { engagement, rates, weeks, meta } = props
  return (
    <AppLayout title={engagement.title}>
      <Link href="/work" className="text-sm text-brand-700 hover:underline">
        Work
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 text-2xl font-semibold break-words">{engagement.title}</h1>
        <EngagementBadge state={engagement.state} />
      </div>
      <p className="mb-6 text-slate-600">
        {companyWithClient(engagement.company, engagement.client)}
      </p>
      {props.nobodyThere ? (
        <div className="mb-6">
          <Alert kind="info">
            Nobody of {engagement.company} has an account here any more, so nobody can approve
            hours. Get in touch with them directly.
          </Alert>
        </div>
      ) : null}
      <Card className="mb-6">
        <Terms engagement={engagement} />
        {rates.length > 1 ? (
          <div className="mt-4 text-sm">
            <h2 className="text-slate-500">All rates</h2>
            <ul>
              {rates.map((row) => (
                <li key={row.from}>
                  {formatRate(row.rate, engagement.currency)} from {formatCalendarDate(row.from)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="mt-4 text-xs text-slate-500">
          The company enters these. If they are not what you agreed on, tell the company before you
          submit hours.
        </p>
      </Card>
      <Card className="mb-6">
        <h2 className="font-semibold">Weeks</h2>
        {weeks.length ? (
          <WeekList
            weeks={weeks}
            currency={engagement.currency}
            href={(week) => `/work/${engagement.id}/weeks/${week.monday}`}
            nothing="No time"
          />
        ) : (
          <p className="mt-2 text-sm text-slate-600">
            You can enter time from {formatCalendarDate(engagement.startsOn)} on.
          </p>
        )}
        <Pagination {...meta} href={(page) => `/work/${engagement.id}?page=${page}`} />
      </Card>
      <Card>
        <TimeZoneForm id={engagement.id} timeZone={props.timeZone} timeZones={props.timeZones} />
      </Card>
    </AppLayout>
  )
}
