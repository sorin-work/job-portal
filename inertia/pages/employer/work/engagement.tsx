import { Link, router, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextInput } from '~/components/ui'
import Pagination from '~/components/pagination'
import { EngagementBadge, Terms, WeekList, type WeekSummary } from '~/components/work'
import type { CompanyEngagement } from '~/pages/employer/work/index'
import { useMay } from '~/lib/use_may'
import { formatCalendarDate } from '@domain/availability'
import { TITLE_MAX, type RateFrom } from '@domain/engagements'
import { formatMinutes, formatRate } from '@domain/hourly_pay'

type Props = {
  engagement: CompanyEngagement
  job: { id: number; title: string }
  rates: RateFrom[]
  today: string
  rateFrom: string | null
  weeks: WeekSummary[]
  meta: { currentPage: number; lastPage: number }
}

function TermsForm({ engagement }: { engagement: CompanyEngagement }) {
  const form = useForm({
    title: engagement.title,
    weeklyHours: formatMinutes(engagement.weeklyLimitMinutes).replace(/:00$/, ''),
    endsOn: engagement.endsOn ?? '',
  })
  function submit(event: FormEvent) {
    event.preventDefault()
    form.put(`/employer/work/${engagement.id}`, { preserveScroll: true })
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Title" name="title" error={form.errors.title}>
        <TextInput
          name="title"
          maxLength={TITLE_MAX}
          value={form.data.title}
          onChange={(e) => form.setData('title', e.target.value)}
          required
        />
      </Field>
      <Field
        label="Most hours per week"
        name="weeklyHours"
        error={form.errors.weeklyHours}
        hint="Counts for all weeks that are not approved yet."
      >
        <TextInput
          name="weeklyHours"
          value={form.data.weeklyHours}
          onChange={(e) => form.setData('weeklyHours', e.target.value)}
          required
        />
      </Field>
      <Field
        label="Last day"
        name="endsOn"
        error={form.errors.endsOn}
        hint="Today at the earliest; empty for no end. Weeks before it can still be submitted and approved afterwards."
      >
        <TextInput
          name="endsOn"
          type="date"
          value={form.data.endsOn}
          onChange={(e) => form.setData('endsOn', e.target.value)}
        />
      </Field>
      <Button variant="secondary" disabled={form.processing}>
        Save
      </Button>
    </form>
  )
}

function RateForm(props: { engagement: CompanyEngagement; today: string; from: string | null }) {
  const { engagement, today, from } = props
  const form = useForm({ rate: '', startsOn: from !== null && from > today ? from : today })
  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/employer/work/${engagement.id}/rates`, {
      preserveScroll: true,
      onSuccess: (page) => {
        if (!Object.keys(page.props.errors ?? {}).length) form.reset('rate')
      },
    })
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field
        label={`New rate per hour in ${engagement.currency}`}
        name="rate"
        error={form.errors.rate}
      >
        <TextInput
          name="rate"
          inputMode="decimal"
          value={form.data.rate}
          onChange={(e) => form.setData('rate', e.target.value)}
          required
        />
      </Field>
      <Field
        label="From"
        name="startsOn"
        error={form.errors.startsOn}
        hint={
          (from ? `${formatCalendarDate(from)} or later; approved weeks keep their rate. ` : '') +
          'A lower rate can only start after today.'
        }
      >
        <TextInput
          name="startsOn"
          type="date"
          min={from ?? engagement.startsOn}
          max={engagement.endsOn ?? undefined}
          value={form.data.startsOn}
          onChange={(e) => form.setData('startsOn', e.target.value)}
          required
        />
      </Field>
      <Button variant="secondary" disabled={form.processing}>
        Change the rate
      </Button>
    </form>
  )
}

export default function EmployerEngagement(props: Props) {
  const { engagement, job, rates, weeks, meta } = props
  const may = useMay()
  const canChange = may('work.manage') && !engagement.isOwn && !engagement.isGone
  const untouched = weeks.every((week) => week.status === null) && meta.lastPage === 1
  return (
    <AppLayout title={`${engagement.name}: ${engagement.title}`} wide>
      <Link href="/employer/work" className="text-sm text-brand-700 hover:underline">
        Work
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 text-2xl font-semibold break-words">{engagement.name}</h1>
        <EngagementBadge state={engagement.state} />
      </div>
      <p className="mb-6 text-sm text-slate-600">
        {engagement.title} ·{' '}
        <Link
          href={`/employer/applications/${engagement.applicationId}`}
          className="text-brand-700 underline"
        >
          application for {job.title}
        </Link>
      </p>
      {engagement.isGone ? (
        <div className="mb-6">
          <Alert kind="info">
            The contractor deleted their account. The approved hours stay here, without a name and
            without their notes.
          </Alert>
        </div>
      ) : engagement.isOwn ? (
        <div className="mb-6">
          <Alert kind="info">
            This is you. Somebody else in the company decides about your rate, dates and hours.
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-3">
        <div className="space-y-6 md:col-span-2">
          <Card>
            <Terms engagement={engagement} />
            {rates.length > 1 ? (
              <div className="mt-4 text-sm">
                <h2 className="text-slate-500">All rates</h2>
                <ul>
                  {rates.map((row) => (
                    <li key={row.from}>
                      {formatRate(row.rate, engagement.currency)} from{' '}
                      {formatCalendarDate(row.from)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>
          <Card>
            <h2 className="font-semibold">Weeks</h2>
            {weeks.length ? (
              <WeekList
                weeks={weeks}
                currency={engagement.currency}
                href={(week) => {
                  const id = week.correction?.sheetId ?? week.sheetId
                  return id ? `/employer/work/weeks/${id}` : null
                }}
                nothing="Not submitted"
              />
            ) : (
              <p className="mt-2 text-sm text-slate-600">
                The first week starts on {formatCalendarDate(engagement.startsOn)}.
              </p>
            )}
            <Pagination {...meta} href={(page) => `/employer/work/${engagement.id}?page=${page}`} />
          </Card>
        </div>
        {canChange ? (
          <aside className="space-y-6">
            <Card>
              <h2 className="mb-3 font-semibold">Another rate</h2>
              <RateForm engagement={engagement} today={props.today} from={props.rateFrom} />
            </Card>
            <Card>
              <h2 className="mb-3 font-semibold">Title, limit and end</h2>
              <TermsForm
                key={`${engagement.endsOn}-${engagement.weeklyLimitMinutes}`}
                engagement={engagement}
              />
            </Card>
            {untouched ? (
              <Card>
                <h2 className="mb-2 font-semibold">Entered by mistake?</h2>
                <p className="mb-3 text-sm text-slate-600">
                  As long as no time is entered, the engagement can be removed.
                </p>
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => {
                    if (confirm(`Remove the engagement with ${engagement.name}?`)) {
                      router.delete(`/employer/work/${engagement.id}`)
                    }
                  }}
                >
                  Remove it
                </Button>
              </Card>
            ) : null}
          </aside>
        ) : null}
      </div>
    </AppLayout>
  )
}
