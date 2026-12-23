import { Link, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextArea } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import { Reason, SheetTable, type SheetDetail } from '~/components/work'
import type { CompanyEngagement } from '~/pages/employer/work/index'
import { REASON_MAX, TIMESHEET_LABELS, type TimesheetStatus } from '@domain/engagements'
import { formatMinutes, formatMoney } from '@domain/hourly_pay'
import { formatWeek } from '@domain/weeks'

type Props = {
  engagement: CompanyEngagement
  sheet: SheetDetail
  approvedBy: string | null
  others: Array<{
    id: number
    correction: number
    status: TimesheetStatus
    minutes: number | null
  }>
  canAskForCorrection: boolean
}

function Decide({ engagement, sheet }: { engagement: CompanyEngagement; sheet: SheetDetail }) {
  const approve = useForm({ version: sheet.version, acceptOverLimit: false })
  const back = useForm({ version: sheet.version, reason: '' })
  const hours = formatMinutes(sheet.minutes!, { sign: sheet.correction > 0 })
  const busy = approve.processing || back.processing

  function sendApproval(event: FormEvent) {
    event.preventDefault()
    const amount = formatMoney(sheet.amount!, engagement.currency)
    if (confirm(`Approve ${hours} hours, ${amount}? Approved hours are locked.`)) {
      approve.post(`/employer/work/weeks/${sheet.id}/approve`, { preserveScroll: true })
    }
  }
  function sendBack(event: FormEvent) {
    event.preventDefault()
    back.post(`/employer/work/weeks/${sheet.id}/return`, { preserveScroll: true })
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <form onSubmit={sendApproval} className="space-y-4">
          <h2 className="font-semibold">Approve</h2>
          {sheet.overLimit > 0 ? (
            <div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={approve.data.acceptOverLimit}
                  onChange={(e) => approve.setData('acceptOverLimit', e.target.checked)}
                />
                <span>
                  I approve the {formatMinutes(sheet.overLimit)} hours above the weekly limit of{' '}
                  {formatMinutes(sheet.weeklyLimitMinutes)} too.
                </span>
              </label>
              {approve.errors.acceptOverLimit ? (
                <p className="mt-1 text-sm text-red-700">{approve.errors.acceptOverLimit}</p>
              ) : null}
            </div>
          ) : null}
          <Button disabled={busy || (sheet.overLimit > 0 && !approve.data.acceptOverLimit)}>
            Approve {hours} hours
          </Button>
          <p className="text-xs text-slate-500">
            Approved hours are locked. If something turns out to be wrong, it takes a correction
            that is approved as well.
          </p>
        </form>
      </Card>
      <Card>
        <form onSubmit={sendBack} className="space-y-4">
          <h2 className="font-semibold">Send back</h2>
          <Field
            label="What should be different?"
            name="reason"
            error={back.errors.reason}
            hint={`${engagement.name} gets this by email.`}
          >
            <TextArea
              name="reason"
              rows={3}
              maxLength={REASON_MAX}
              value={back.data.reason}
              onChange={(e) => back.setData('reason', e.target.value)}
              required
            />
          </Field>
          <Button variant="secondary" disabled={busy}>
            Send back
          </Button>
        </form>
      </Card>
    </div>
  )
}

function AskForCorrection({ id, name }: { id: number; name: string }) {
  const [open, setOpen] = useState(false)
  const form = useForm({ reason: '' })
  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/employer/work/weeks/${id}/correction`, { preserveScroll: true })
  }
  if (!open) {
    return (
      <Button type="button" variant="link" onClick={() => setOpen(true)}>
        Something is wrong in this week
      </Button>
    )
  }
  return (
    <Card>
      <form onSubmit={submit} className="space-y-4">
        <Field
          label="What has to be corrected?"
          name="reason"
          error={form.errors.reason}
          hint={`${name} gets this by email and submits a correction. Until you approve it, the approved hours count.`}
        >
          <TextArea
            name="reason"
            rows={3}
            maxLength={REASON_MAX}
            value={form.data.reason}
            onChange={(e) => form.setData('reason', e.target.value)}
            required
          />
        </Field>
        <Button variant="secondary" disabled={form.processing}>
          Ask for a correction
        </Button>
      </form>
    </Card>
  )
}

export default function EmployerWeek(props: Props) {
  const { engagement, sheet, others } = props
  const name = (correction: number) => (correction ? `Correction ${correction}` : 'The week itself')
  return (
    <AppLayout title={`${engagement.name}: ${formatWeek(sheet.monday)}`}>
      <Link
        href={`/employer/work/${engagement.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        {engagement.name}, {engagement.title}
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">
          {sheet.correction ? `Correction ${sheet.correction}: ` : ''}
          {formatWeek(sheet.monday)}
        </h1>
        <StatusBadge status={sheet.status} label={TIMESHEET_LABELS[sheet.status]} />
      </div>

      {sheet.status === 'returned' ? (
        <Card className="space-y-3">
          <p className="text-sm text-slate-600">
            {engagement.name} has this week again and can change it. You see the hours when they are
            submitted.
          </p>
          <Reason title="Your reason" text={sheet.returnReason} />
        </Card>
      ) : (
        <Card className="mb-6 space-y-4">
          <Reason title="What was wrong" text={sheet.correctionReason} />
          <SheetTable sheet={sheet} currency={engagement.currency} />
          {props.approvedBy ? (
            <p className="text-xs text-slate-500">
              Approved by {props.approvedBy} on {new Date(sheet.approvedAt!).toLocaleDateString()}{' '}
              and locked.
            </p>
          ) : (
            <Reason title="Sent back before because" text={sheet.returnReason} />
          )}
        </Card>
      )}

      {sheet.status === 'submitted' ? (
        engagement.isOwn ? (
          <Alert kind="info">
            These are your own hours. Somebody else in the company has to approve them. If you are
            the only one, invite a colleague first.
          </Alert>
        ) : (
          <Decide key={sheet.version} engagement={engagement} sheet={sheet} />
        )
      ) : null}
      {props.canAskForCorrection && !engagement.isOwn ? (
        <AskForCorrection id={sheet.id} name={engagement.name} />
      ) : null}

      {others.length ? (
        <Card className="mt-6">
          <h2 className="mb-2 font-semibold">Also for this week</h2>
          <ul className="space-y-1 text-sm">
            {others.map((other) => (
              <li key={other.id} className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/employer/work/weeks/${other.id}`}
                  className="text-brand-700 underline"
                >
                  {name(other.correction)}
                </Link>
                {other.minutes !== null ? (
                  <span>{formatMinutes(other.minutes, { sign: other.correction > 0 })} h</span>
                ) : null}
                <StatusBadge status={other.status} label={TIMESHEET_LABELS[other.status]} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </AppLayout>
  )
}
