import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import {
  OverLimit,
  Reason,
  SheetTable,
  type EngagementTerms,
  type SheetDetail,
} from '~/components/work'
import { formatCalendarDate } from '@domain/availability'
import {
  NOTE_MAX,
  REASON_MAX,
  TIMESHEET_LABELS,
  canEdit,
  overLimit,
  type TypedDay,
} from '@domain/engagements'
import { formatMinutes, parseHours } from '@domain/hourly_pay'
import { companyWithClient } from '@domain/house'
import { formatDay, formatWeek } from '@domain/weeks'

type Week = {
  monday: string
  days: Array<{ day: string; isFuture: boolean }>
  submitFrom: string
  canSubmit: boolean
  canEdit: boolean
  sheet: SheetDetail | null
  corrections: SheetDetail[]
  canCorrect: boolean
  approved: Record<string, number>
  previous: string | null
  next: string | null
}

type Props = {
  engagement: EngagementTerms & { company: string; client: string | null }
  week: Week
}

const timeInput = (minutes: number | undefined) => (minutes ? formatMinutes(minutes) : '')

/** The days with a field for the time, and one for a note when `notes` is set. */
function DayFields(props: {
  week: Week
  days: TypedDay[]
  notes: boolean
  errors: Record<string, string>
  onChange: (days: TypedDay[]) => void
}) {
  const { days, errors } = props
  const set = (index: number, patch: Partial<TypedDay>) =>
    props.onChange(days.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  return (
    <ul className="divide-y divide-slate-100">
      {days.map((row, index) => {
        const { isFuture } = props.week.days[index]
        const error = errors[`days.${index}.time`] ?? errors[`days.${index}.note`]
        const label = formatDay(row.day)
        return (
          <li key={row.day} className="py-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className={'w-40 text-sm ' + (isFuture ? 'text-slate-400' : 'text-slate-700')}>
                {label}
              </span>
              <TextInput
                name={`time-${row.day}`}
                aria-label={`Time on ${label}`}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `error-${row.day}` : undefined}
                className="max-w-24 text-right tabular-nums"
                inputMode="text"
                autoComplete="off"
                placeholder="0:00"
                maxLength={20}
                disabled={isFuture}
                value={row.time}
                onChange={(e) => set(index, { time: e.target.value })}
              />
              {props.notes ? (
                <div className="min-w-48 flex-1">
                  <TextInput
                    name={`note-${row.day}`}
                    aria-label={`Note for ${label}`}
                    placeholder={isFuture ? '' : 'What you worked on'}
                    maxLength={NOTE_MAX}
                    disabled={isFuture}
                    value={row.note}
                    onChange={(e) => set(index, { note: e.target.value })}
                  />
                </div>
              ) : (
                <span className="text-sm text-slate-500">
                  approved: {formatMinutes(props.week.approved[row.day] ?? 0)}
                </span>
              )}
            </div>
            {error ? (
              <p id={`error-${row.day}`} className="mt-1 text-sm text-red-700">
                {error}
              </p>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

function Total({ days, limit }: { days: TypedDay[]; limit: number }) {
  const minutes = days.reduce((sum, { time }) => sum + (parseHours(time) ?? 0), 0)
  return (
    <p className="border-t border-slate-200 pt-3 text-sm font-medium" aria-live="polite">
      Together {formatMinutes(minutes)} hours <OverLimit minutes={overLimit(minutes, limit)} />
    </p>
  )
}

function WeekForm({ engagement, week }: Props) {
  const saved = new Map(week.sheet?.days.map((day) => [day.day, day]))
  const form = useForm({
    days: week.days.map(({ day }) => ({
      day,
      time: timeInput(saved.get(day)?.minutes),
      note: saved.get(day)?.note ?? '',
    })),
  })

  function send(submit: boolean) {
    form.transform((data) => ({ ...data, submit }))
    form.put(`/work/${engagement.id}/weeks/${week.monday}`, { preserveScroll: true })
  }

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        send(false)
      }}
      className="space-y-4"
    >
      <p className="text-sm text-slate-600">
        Write the time like 7:30 or 7.5. The company sees your hours once you submit them.
      </p>
      <DayFields
        week={week}
        days={form.data.days}
        notes
        errors={form.errors as Record<string, string>}
        onChange={(days) => form.setData('days', days)}
      />
      <Total days={form.data.days} limit={engagement.weeklyLimitMinutes} />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={form.processing}>
          Save
        </Button>
        <Button
          type="button"
          disabled={form.processing || !week.canSubmit}
          onClick={() => send(true)}
        >
          Submit week
        </Button>
        <span className="text-xs text-slate-500">
          {week.canSubmit
            ? 'You can take it back until the company has decided.'
            : `This week can be submitted from ${formatCalendarDate(week.submitFrom)} on.`}
        </span>
      </div>
    </form>
  )
}

function CorrectionForm({ engagement, week }: Props) {
  const pending = week.corrections.find((sheet) => canEdit(sheet.status))
  const difference = new Map(pending?.days.map((day) => [day.day, day.minutes]))
  const form = useForm({
    days: week.days.map(({ day }) => ({
      day,
      time: timeInput((week.approved[day] ?? 0) + (difference.get(day) ?? 0)),
      note: '',
    })),
    reason: pending?.correctionReason ?? '',
  })
  const url = `/work/${engagement.id}/weeks/${week.monday}/correction`
  const errors = form.errors as Record<string, string>

  function send(submit: boolean) {
    form.transform((data) => ({ ...data, submit }))
    form.put(url, { preserveScroll: true })
  }

  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        send(false)
      }}
      className="space-y-4"
    >
      <p className="text-sm text-slate-600">
        Write how the week should have been. The company gets the difference to approve. Until then
        the approved hours count, and they stay on record in any case.
      </p>
      <DayFields
        week={week}
        days={form.data.days}
        notes={false}
        errors={errors}
        onChange={(days) => form.setData('days', days)}
      />
      <Total
        days={form.data.days}
        limit={week.sheet?.weeklyLimitMinutes ?? engagement.weeklyLimitMinutes}
      />
      <Field label="What was wrong?" name="reason" error={errors.reason}>
        <TextArea
          name="reason"
          rows={2}
          maxLength={REASON_MAX}
          value={form.data.reason}
          onChange={(e) => form.setData('reason', e.target.value)}
          required
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={form.processing}>
          Save
        </Button>
        <Button type="button" disabled={form.processing} onClick={() => send(true)}>
          Submit correction
        </Button>
        {pending ? (
          <Button
            type="button"
            variant="link"
            disabled={form.processing}
            onClick={() => {
              if (confirm('Discard this correction? The approved hours stay as they are.')) {
                router.delete(url, { preserveScroll: true })
              }
            }}
          >
            Discard
          </Button>
        ) : null}
      </div>
    </form>
  )
}

function TakeBack({ engagement, week }: Props) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        onClick={() =>
          router.post(
            `/work/${engagement.id}/weeks/${week.monday}/take-back`,
            {},
            {
              preserveScroll: true,
              onStart: () => setBusy(true),
              onFinish: () => setBusy(false),
            }
          )
        }
      >
        Take it back
      </Button>
      <span className="text-xs text-slate-500">To change something before it is approved.</span>
    </div>
  )
}

export default function WorkWeek({ engagement, week }: Props) {
  const { sheet, corrections } = week
  const pending = corrections.find((other) => other.status !== 'approved')
  const [correcting, setCorrecting] = useState(false)
  const link = (monday: string) => `/work/${engagement.id}/weeks/${monday}`

  return (
    <AppLayout title={`Hours: ${formatWeek(week.monday)}`}>
      <Link href={`/work/${engagement.id}`} className="text-sm text-brand-700 hover:underline">
        {engagement.title}
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">{formatWeek(week.monday)}</h1>
        {sheet ? (
          <StatusBadge status={sheet.status} label={TIMESHEET_LABELS[sheet.status]} />
        ) : null}
      </div>
      <p className="text-slate-600">{companyWithClient(engagement.company, engagement.client)}</p>
      <nav className="mt-2 mb-6 flex gap-6 text-sm" aria-label="Weeks">
        {week.previous ? (
          <Link href={link(week.previous)} className="text-brand-700 hover:underline">
            Week before
          </Link>
        ) : null}
        {week.next ? (
          <Link href={link(week.next)} className="text-brand-700 hover:underline">
            Week after
          </Link>
        ) : null}
      </nav>

      {sheet?.status === 'returned' ? (
        <div className="mb-6">
          <Alert kind="error">
            <p className="font-medium">
              {engagement.company} sent this week back. Change it and submit it again.
            </p>
            <p className="mt-1 break-words whitespace-pre-line">{sheet.returnReason}</p>
          </Alert>
        </div>
      ) : null}

      <Card className="mb-6">
        {week.canEdit ? (
          <WeekForm key={`${week.monday}-${sheet?.version}`} engagement={engagement} week={week} />
        ) : (
          <>
            <SheetTable sheet={sheet!} currency={engagement.currency} />
            {sheet!.status === 'submitted' ? (
              <TakeBack engagement={engagement} week={week} />
            ) : (
              <p className="mt-4 text-xs text-slate-500">
                Approved on {new Date(sheet!.approvedAt!).toLocaleDateString()} and locked.
              </p>
            )}
          </>
        )}
      </Card>

      {corrections
        .filter((other) => !canEdit(other.status))
        .map((other) => (
          <Card key={other.id} className="mb-6">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h2 className="font-semibold">Correction {other.correction}</h2>
              <StatusBadge status={other.status} label={TIMESHEET_LABELS[other.status]} />
            </div>
            <Reason title="What was wrong" text={other.correctionReason} />
            <SheetTable sheet={other} currency={engagement.currency} />
            {other.status === 'submitted' ? <TakeBack engagement={engagement} week={week} /> : null}
          </Card>
        ))}

      {week.canCorrect ? (
        pending || correcting ? (
          <Card>
            <h2 className="mb-3 font-semibold">Correct this week</h2>
            {pending?.returnReason ? (
              <div className="mb-4">
                <Alert kind="error">
                  <p className="font-medium">{engagement.company} wrote:</p>
                  <p className="mt-1 break-words whitespace-pre-line">{pending.returnReason}</p>
                </Alert>
              </div>
            ) : null}
            <CorrectionForm
              key={`${week.monday}-${pending?.version}`}
              engagement={engagement}
              week={week}
            />
          </Card>
        ) : (
          <Button type="button" variant="link" onClick={() => setCorrecting(true)}>
            Something is wrong in this week
          </Button>
        )
      ) : null}
    </AppLayout>
  )
}
