import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { OpenBeforeStart, type OpenBefore } from '~/components/project_start'
import { Alert, Button, Card, Field, Select, TextInput } from '~/components/ui'
import { TITLE_MAX } from '@domain/engagements'
import { CURRENCIES } from '@domain/job_options'

type Props = {
  application: { id: number; name: string }
  initial: {
    title: string
    currency: string
    rate: string
    weeklyHours: string
    startsOn: string
    endsOn: string
  }
  from: 'offer' | 'engagement' | null
  offer: { kind: 'employee' | 'contractor'; byHour: boolean } | null
  openBefore: OpenBefore[]
}

export default function NewEngagement({ application, initial, from, offer, openBefore }: Props) {
  const form = useForm({ applicationId: application.id, ...initial })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post('/employer/work')
  }

  return (
    <AppLayout title={`Start an engagement with ${application.name}`}>
      <Link
        href={`/employer/applications/${application.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        {application.name}
      </Link>
      <h1 className="text-2xl font-semibold">Start an engagement</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        For a contractor who is paid by the hour. {application.name} gets an email with these terms,
        enters time every week, and you approve it.
        {from === 'offer' ? ' The form is filled in from the offer that was accepted.' : ''}
        {from === 'engagement' ? ' The form is filled in from the engagement before.' : ''}
      </p>
      <OpenBeforeStart name={application.name} projects={openBefore} />
      {offer?.kind === 'employee' ? (
        <div className="mb-6">
          <Alert kind="info">
            The accepted offer is for an employee. An engagement here is work by the hour with hours
            to approve; it pays no salary.
          </Alert>
        </div>
      ) : offer && !offer.byHour && from === 'offer' ? (
        <div className="mb-6">
          <Alert kind="info">
            The accepted offer is not paid by the hour, so please enter the rate per hour yourself.
          </Alert>
        </div>
      ) : null}
      <Card>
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
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Rate per hour" name="rate" error={form.errors.rate}>
              <TextInput
                name="rate"
                inputMode="decimal"
                placeholder="42.50"
                value={form.data.rate}
                onChange={(e) => form.setData('rate', e.target.value)}
                required
              />
            </Field>
            <Field
              label="Currency"
              name="currency"
              error={form.errors.currency}
              hint="Cannot be changed later."
            >
              <Select
                name="currency"
                value={form.data.currency}
                onChange={(e) => form.setData('currency', e.target.value)}
              >
                {CURRENCIES.map((currency) => (
                  <option key={currency}>{currency}</option>
                ))}
              </Select>
            </Field>
            <Field
              label="Most hours per week"
              name="weeklyHours"
              error={form.errors.weeklyHours}
              hint="More can be entered. You see a mark and decide."
            >
              <TextInput
                name="weeklyHours"
                inputMode="decimal"
                value={form.data.weeklyHours}
                onChange={(e) => form.setData('weeklyHours', e.target.value)}
                required
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First day" name="startsOn" error={form.errors.startsOn}>
              <TextInput
                name="startsOn"
                type="date"
                value={form.data.startsOn}
                onChange={(e) => form.setData('startsOn', e.target.value)}
                required
              />
            </Field>
            <Field
              label="Last day"
              name="endsOn"
              error={form.errors.endsOn}
              hint="Leave it empty if there is no end yet."
            >
              <TextInput
                name="endsOn"
                type="date"
                value={form.data.endsOn}
                onChange={(e) => form.setData('endsOn', e.target.value)}
              />
            </Field>
          </div>
          <Button disabled={form.processing}>Start the engagement</Button>
        </form>
      </Card>
    </AppLayout>
  )
}
