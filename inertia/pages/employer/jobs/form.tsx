import { Link, router, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, Select, TextArea, TextInput } from '~/components/ui'
import StatusBadge from '~/components/status_badge'
import {
  ADVERT_DAYS,
  CURRENCIES,
  EMPLOYMENT_TYPES,
  REMOTE_POLICIES,
  SALARY_PERIODS,
  SENIORITIES,
} from '@domain/job_options'

type JobForm = {
  id: number
  status: string
  title: string
  description: string
  location: string
  remotePolicy: string
  employmentType: string
  seniority: string
  salaryMin: number | null
  salaryMax: number | null
  salaryCurrency: string
  salaryPeriod: string
  advertDays: number
  tags: string[]
  path: string
  actions: string[]
}

function options(record: Record<string, string>) {
  return Object.entries(record).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ))
}

export default function JobFormPage(props: { job: JobForm | null }) {
  const job = props.job
  const form = useForm({
    title: job?.title ?? '',
    description: job?.description ?? '',
    location: job?.location ?? '',
    remotePolicy: job?.remotePolicy ?? 'onsite',
    employmentType: job?.employmentType ?? 'full_time',
    seniority: job?.seniority ?? 'mid',
    salaryMin: job?.salaryMin?.toString() ?? '',
    salaryMax: job?.salaryMax?.toString() ?? '',
    salaryCurrency: job?.salaryCurrency ?? 'EUR',
    salaryPeriod: job?.salaryPeriod ?? 'year',
    advertDays: (job?.advertDays ?? ADVERT_DAYS.default).toString(),
    tags: (job?.tags ?? []).join(', '),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => {
      const hasSalary = data.salaryMin !== '' || data.salaryMax !== ''
      return {
        title: data.title,
        description: data.description,
        location: data.location || undefined,
        remotePolicy: data.remotePolicy,
        employmentType: data.employmentType,
        seniority: data.seniority,
        salaryMin: data.salaryMin === '' ? undefined : Number(data.salaryMin),
        salaryMax: data.salaryMax === '' ? undefined : Number(data.salaryMax),
        salaryCurrency: hasSalary ? data.salaryCurrency : undefined,
        salaryPeriod: hasSalary ? data.salaryPeriod : undefined,
        advertDays: Number(data.advertDays),
        tags: data.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
      }
    })
    if (job) {
      form.put(`/employer/jobs/${job.id}`, { preserveScroll: true })
    } else {
      form.post('/employer/jobs')
    }
  }

  return (
    <AppLayout title={job ? `Edit ${job.title}` : 'New advert'}>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/employer/jobs" className="text-sm text-brand-700 hover:underline">
            Your adverts
          </Link>
          <h1 className="text-2xl font-semibold">
            {job ? job.title : 'New advert'} {job ? <StatusBadge status={job.status} /> : null}
          </h1>
        </div>
        {job ? (
          <div className="flex gap-2">
            {job.status === 'published' ? (
              <a href={job.path} className="text-sm text-brand-700 hover:underline">
                View the public page
              </a>
            ) : null}
            {job.actions.includes('publish') ? (
              <Button type="button" onClick={() => router.post(`/employer/jobs/${job.id}/publish`)}>
                Publish
              </Button>
            ) : null}
            {job.actions.includes('reopen') ? (
              <Button type="button" onClick={() => router.post(`/employer/jobs/${job.id}/reopen`)}>
                Put back up
              </Button>
            ) : null}
            {job.actions.includes('close') ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  if (confirm('Close this advert? It stops taking applications.')) {
                    router.post(`/employer/jobs/${job.id}/close`)
                  }
                }}
              >
                Close
              </Button>
            ) : null}
            {job.actions.includes('delete') ? (
              <Button
                type="button"
                variant="danger"
                onClick={() => {
                  if (confirm('Delete this draft?')) router.delete(`/employer/jobs/${job.id}`)
                }}
              >
                Delete
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <form onSubmit={submit} className="space-y-6">
        <Card className="space-y-4">
          <Field label="Job title" name="title" error={form.errors.title}>
            <TextInput
              name="title"
              value={form.data.title}
              onChange={(e) => form.setData('title', e.target.value)}
              required
            />
          </Field>
          <Field
            label="Description"
            name="description"
            error={form.errors.description}
            hint="Markdown: ## headings, **bold**, lists and links. Other HTML is removed."
          >
            <TextArea
              name="description"
              rows={14}
              value={form.data.description}
              onChange={(e) => form.setData('description', e.target.value)}
              required
            />
          </Field>
          <Field
            label="Tags"
            name="tags"
            error={form.errors.tags}
            hint="Up to 8, separated by commas, for example: TypeScript, PostgreSQL"
          >
            <TextInput
              name="tags"
              value={form.data.tags}
              onChange={(e) => form.setData('tags', e.target.value)}
            />
          </Field>
        </Card>

        <Card className="grid gap-4 md:grid-cols-3">
          <Field label="Location" name="location" error={form.errors.location}>
            <TextInput
              name="location"
              placeholder="City, country"
              value={form.data.location}
              onChange={(e) => form.setData('location', e.target.value)}
            />
          </Field>
          <Field label="Remote" name="remotePolicy" error={form.errors.remotePolicy}>
            <Select
              name="remotePolicy"
              value={form.data.remotePolicy}
              onChange={(e) => form.setData('remotePolicy', e.target.value)}
            >
              {options(REMOTE_POLICIES)}
            </Select>
          </Field>
          <Field label="Employment" name="employmentType" error={form.errors.employmentType}>
            <Select
              name="employmentType"
              value={form.data.employmentType}
              onChange={(e) => form.setData('employmentType', e.target.value)}
            >
              {options(EMPLOYMENT_TYPES)}
            </Select>
          </Field>
          <Field label="Seniority" name="seniority" error={form.errors.seniority}>
            <Select
              name="seniority"
              value={form.data.seniority}
              onChange={(e) => form.setData('seniority', e.target.value)}
            >
              {options(SENIORITIES)}
            </Select>
          </Field>
          <Field
            label="Advert runs for (days)"
            name="advertDays"
            error={form.errors.advertDays}
            hint={`${ADVERT_DAYS.min} to ${ADVERT_DAYS.max} days from publishing.`}
          >
            <TextInput
              name="advertDays"
              type="number"
              min={ADVERT_DAYS.min}
              max={ADVERT_DAYS.max}
              value={form.data.advertDays}
              onChange={(e) => form.setData('advertDays', e.target.value)}
            />
          </Field>
        </Card>

        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Salary</h2>
          <p className="mb-4 text-xs text-slate-500">
            Optional, but adverts with a salary get more applications. Leave both empty to hide it.
          </p>
          <div className="grid gap-4 md:grid-cols-4">
            <Field label="From" name="salaryMin" error={form.errors.salaryMin}>
              <TextInput
                name="salaryMin"
                type="number"
                min={0}
                value={form.data.salaryMin}
                onChange={(e) => form.setData('salaryMin', e.target.value)}
              />
            </Field>
            <Field label="To" name="salaryMax" error={form.errors.salaryMax}>
              <TextInput
                name="salaryMax"
                type="number"
                min={0}
                value={form.data.salaryMax}
                onChange={(e) => form.setData('salaryMax', e.target.value)}
              />
            </Field>
            <Field label="Currency" name="salaryCurrency" error={form.errors.salaryCurrency}>
              <Select
                name="salaryCurrency"
                value={form.data.salaryCurrency}
                onChange={(e) => form.setData('salaryCurrency', e.target.value)}
              >
                {CURRENCIES.map((currency) => (
                  <option key={currency}>{currency}</option>
                ))}
              </Select>
            </Field>
            <Field label="Per" name="salaryPeriod" error={form.errors.salaryPeriod}>
              <Select
                name="salaryPeriod"
                value={form.data.salaryPeriod}
                onChange={(e) => form.setData('salaryPeriod', e.target.value)}
              >
                {options(SALARY_PERIODS)}
              </Select>
            </Field>
          </div>
        </Card>

        <Button disabled={form.processing}>{job ? 'Save changes' : 'Save draft'}</Button>
      </form>
    </AppLayout>
  )
}
