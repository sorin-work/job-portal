import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import OfferTextField from '~/components/offer_text_field'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select, TextInput } from '~/components/ui'
import { CURRENCIES, SALARY_PERIODS } from '@domain/job_options'
import { OFFER_EXAMPLES, OFFER_KINDS, OFFER_LIMITS, type OfferKind } from '@domain/offer'

type Values = {
  role: string
  kind: OfferKind
  amount: string
  currency: string
  period: string
  hoursPerWeek: string
  startDate: string
  endDate: string
  validUntil: string
  body: string
}

type Props = {
  application: { id: number; name: string; job: string }
  draftId: number | null
  values: Values
  isOut: boolean
  templates: Array<{ id: number; name: string; body: string }>
}

export default function OfferForm(props: Props) {
  const { application, templates } = props
  const form = useForm<Values>(props.values)
  const { data, errors, setData } = form

  function submit(event: FormEvent) {
    event.preventDefault()
    form.put(`/employer/applications/${application.id}/offer`)
  }

  function start(from: string) {
    const body =
      from === 'example'
        ? OFFER_EXAMPLES[data.kind]
        : templates.find((template) => String(template.id) === from)?.body
    if (body === undefined) return
    if (data.body.trim() && data.body !== body && !confirm('Replace the text that is there?')) {
      return
    }
    setData('body', body)
  }

  const input = (name: keyof Values, extra: Record<string, unknown> = {}) => (
    <TextInput
      name={name}
      value={data[name]}
      onChange={(event) => setData(name, event.target.value)}
      aria-describedby={errors[name] ? `${name}-error` : undefined}
      {...extra}
    />
  )

  return (
    <AppLayout title={`Offer for ${application.name}`}>
      <Link
        href={`/employer/applications/${application.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        {application.name}, {application.job}
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">Offer for {application.name}</h1>
      {props.isOut ? (
        <div className="mb-6">
          <Alert kind="info">
            An offer is waiting for an answer. It stays as it is and can still be accepted until you
            send this one, which then takes its place.
          </Alert>
        </div>
      ) : null}

      <form onSubmit={submit} className="space-y-6">
        <Card>
          <h2 className="mb-4 text-lg font-semibold">Terms</h2>
          <div className="grid gap-4 sm:grid-cols-6">
            <div className="sm:col-span-4">
              <Field label="Role" name="role" error={errors.role}>
                {input('role', { maxLength: 140, required: true })}
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Works as" name="kind" error={errors.kind}>
                <Select
                  name="kind"
                  value={data.kind}
                  onChange={(event) => setData('kind', event.target.value as OfferKind)}
                >
                  {Object.entries(OFFER_KINDS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Pay" name="amount" error={errors.amount}>
                {input('amount', { inputMode: 'decimal', placeholder: '60000', required: true })}
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Currency" name="currency" error={errors.currency}>
                <Select
                  name="currency"
                  value={data.currency}
                  onChange={(event) => setData('currency', event.target.value)}
                >
                  {CURRENCIES.map((currency) => (
                    <option key={currency}>{currency}</option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Period" name="period" error={errors.period}>
                <Select
                  name="period"
                  value={data.period}
                  onChange={(event) => setData('period', event.target.value)}
                >
                  {Object.entries(SALARY_PERIODS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field
                label="Hours per week"
                name="hoursPerWeek"
                error={errors.hoursPerWeek}
                hint={data.kind === 'contractor' ? 'At most this many.' : undefined}
              >
                {input('hoursPerWeek', {
                  type: 'number',
                  step: 0.5,
                  min: OFFER_LIMITS.hours.min,
                  max: OFFER_LIMITS.hours.max,
                  required: true,
                })}
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="First day" name="startDate" error={errors.startDate}>
                {input('startDate', { type: 'date', required: true })}
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field
                label="Last day (optional)"
                name="endDate"
                error={errors.endDate}
                hint="Leave it empty if there is none."
              >
                {input('endDate', { type: 'date' })}
              </Field>
            </div>
            <div className="sm:col-span-3">
              <Field
                label="Can be accepted until"
                name="validUntil"
                error={errors.validUntil}
                hint="Until the end of that day, wherever the candidate is."
              >
                {input('validUntil', { type: 'date', required: true })}
              </Field>
            </div>
          </div>
        </Card>

        <Card>
          <h2 className="mb-1 text-lg font-semibold">Text</h2>
          <p className="mb-4 text-sm text-slate-600">
            The terms above are shown as a table with it. We check no law: have a text you use for
            the first time read by somebody who knows it.
          </p>
          <div className="mb-4">
            <Field
              label="Start from"
              name="template"
              hint={
                <Link href="/employer/offer-templates" className="underline">
                  Your templates
                </Link>
              }
            >
              <Select name="template" value="" onChange={(event) => start(event.target.value)}>
                <option value="">Choose a text</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
                <option value="example">
                  Our example for {data.kind === 'employee' ? 'employees' : 'contractors'}
                </option>
              </Select>
            </Field>
          </div>
          <OfferTextField
            value={data.body}
            onChange={(body) => setData('body', body)}
            error={errors.body}
          />
        </Card>

        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={form.processing}>Save and preview</Button>
          <p className="text-sm text-slate-600">Nothing is sent yet.</p>
        </div>
      </form>
    </AppLayout>
  )
}
