import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import { postJson } from '~/lib/post_json'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select, TextArea, TextInput } from '~/components/ui'
import SkillRequirements, {
  requirementsToSend,
  toRequirements,
} from '~/components/skill_requirements'
import { ClientField } from '~/components/house'
import StatusBadge from '~/components/status_badge'
import { VideoQuestionsHint } from '~/components/video_answers'
import { CheckAdvert, DraftFromNotes } from '~/components/advert_drafting'
import { ReferralSetup } from '~/components/referrals'
import { HiringManagers, type Givable } from '~/components/team'
import { CaseSetup } from '~/components/case_card'
import { ExerciseSetup } from '~/components/exercise_card'
import { useMay } from '~/lib/use_may'
import { gapsInAdvert, listGaps } from '@domain/advert_gaps'
import { splitTags, type AdvertForm } from '@domain/advert_form'
import {
  ADVERT_DAYS,
  CURRENCIES,
  EMPLOYMENT_TYPES,
  REMOTE_POLICIES,
  SALARY_PERIODS,
  SENIORITIES,
} from '@domain/job_options'
import type { JobSkill } from '@domain/matching'

type Question = { id?: number; prompt: string; kind: 'text' | 'yes_no'; required: boolean }

function QuestionsEditor(props: {
  value: Question[]
  onChange: (value: Question[]) => void
  errors: Record<string, string>
}) {
  const { value, onChange } = props
  const set = (index: number, patch: Partial<Question>) =>
    onChange(value.map((q, i) => (i === index ? { ...q, ...patch } : q)))
  const move = (index: number, by: number) => {
    const next = [...value]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item)
    onChange(next)
  }

  return (
    <div className="space-y-3">
      {value.map((question, index) => (
        <div key={question.id ?? `new-${index}`} className="rounded-md border border-slate-200 p-3">
          <Field
            label={`Question ${index + 1}`}
            name={`questions.${index}.prompt`}
            error={props.errors[`questions.${index}.prompt`]}
          >
            <TextInput
              name={`questions.${index}.prompt`}
              value={question.prompt}
              onChange={(e) => set(index, { prompt: e.target.value })}
            />
          </Field>
          <div className="mt-2 flex flex-wrap items-center gap-4 text-sm">
            <Select
              name={`questions.${index}.kind`}
              className="w-40"
              value={question.kind}
              onChange={(e) => set(index, { kind: e.target.value as Question['kind'] })}
            >
              <option value="text">Written answer</option>
              <option value="yes_no">Yes or no</option>
            </Select>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={question.required}
                onChange={(e) => set(index, { required: e.target.checked })}
              />
              Required
            </label>
            <span className="ml-auto space-x-3">
              {index > 0 ? (
                <Button type="button" variant="link" onClick={() => move(index, -1)}>
                  Up
                </Button>
              ) : null}
              {index < value.length - 1 ? (
                <Button type="button" variant="link" onClick={() => move(index, 1)}>
                  Down
                </Button>
              ) : null}
              <Button
                type="button"
                variant="link"
                onClick={() => onChange(value.filter((_, i) => i !== index))}
              >
                Remove
              </Button>
            </span>
          </div>
        </div>
      ))}
      {value.length < 10 ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => onChange([...value, { prompt: '', kind: 'text', required: true }])}
        >
          Add a question
        </Button>
      ) : null}
    </div>
  )
}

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
  asksIdentity: boolean
  client: string
  tags: string[]
  requirements: JobSkill[]
  questions: Question[]
  path: string
  actions: string[]
}

function DescriptionEditor(props: {
  value: string
  onChange: (value: string) => void
  error?: string
}) {
  const [tab, setTab] = useState<'write' | 'preview'>('write')
  const [html, setHtml] = useState('')
  const [failed, setFailed] = useState(false)

  async function showPreview() {
    setTab('preview')
    setFailed(false)
    try {
      const result = await postJson<{ html: string }>('/employer/jobs/preview', {
        description: props.value,
      })
      setHtml(result.html)
    } catch {
      setFailed(true)
    }
  }

  return (
    <Field
      label="Description"
      name="description"
      error={props.error}
      hint="Markdown: ## headings, **bold**, lists and links. Other HTML is removed."
    >
      <div className="mb-1 flex gap-3 text-sm" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'write'}
          className={tab === 'write' ? 'font-medium text-brand-700' : 'text-slate-600'}
          onClick={() => setTab('write')}
        >
          Write
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'preview'}
          className={tab === 'preview' ? 'font-medium text-brand-700' : 'text-slate-600'}
          onClick={showPreview}
        >
          Preview
        </button>
      </div>
      {tab === 'write' ? (
        <TextArea
          name="description"
          rows={14}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          required
        />
      ) : failed ? (
        <p className="text-sm text-red-700">The preview could not be loaded.</p>
      ) : (
        <div
          className="prose-job min-h-40 space-y-3 rounded-md border border-slate-200 bg-white p-3 text-slate-800"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </Field>
  )
}

function options(record: Record<string, string>) {
  return Object.entries(record).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ))
}

/** A new advert before anybody typed something. */
const BLANK: AdvertForm = {
  title: '',
  description: '',
  location: '',
  remotePolicy: 'onsite',
  employmentType: 'full_time',
  seniority: 'mid',
  salaryMin: '',
  salaryMax: '',
  salaryCurrency: 'EUR',
  salaryPeriod: 'year',
  tags: '',
  questions: [],
}

export default function JobFormPage(props: {
  job: JobForm | null
  identityChecks: boolean
  canDraft: boolean
  isHouse: boolean
  interviewsAvailable?: boolean
  exercisesAvailable?: boolean
  managers?: Givable[]
}) {
  const job = props.job
  const may = useMay()
  const [draftsTaken, setDraftsTaken] = useState(0)
  const form = useForm({
    title: job?.title ?? BLANK.title,
    description: job?.description ?? BLANK.description,
    location: job?.location ?? BLANK.location,
    remotePolicy: job?.remotePolicy ?? BLANK.remotePolicy,
    employmentType: job?.employmentType ?? BLANK.employmentType,
    seniority: job?.seniority ?? BLANK.seniority,
    salaryMin: job?.salaryMin?.toString() ?? '',
    salaryMax: job?.salaryMax?.toString() ?? '',
    salaryCurrency: job?.salaryCurrency ?? BLANK.salaryCurrency,
    salaryPeriod: job?.salaryPeriod ?? BLANK.salaryPeriod,
    advertDays: (job?.advertDays ?? ADVERT_DAYS.default).toString(),
    asksIdentity: job?.asksIdentity ?? false,
    client: job?.client ?? '',
    tags: (job?.tags ?? []).join(', '),
    requirements: toRequirements(job?.requirements ?? []),
    questions: job?.questions ?? ([] as Question[]),
  })

  const gaps = gapsInAdvert({ ...form.data, tags: splitTags(form.data.tags) })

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
        asksIdentity: props.identityChecks ? data.asksIdentity : undefined,
        client: props.isHouse ? data.client || undefined : undefined,
        tags: splitTags(data.tags),
        requirements: requirementsToSend(data.tags, data.requirements),
        questions: data.questions,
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
            {may('adverts.create') ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => router.post(`/employer/jobs/${job.id}/duplicate`)}
              >
                Duplicate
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

      {props.canDraft ? (
        <div className="mb-6">
          <DraftFromNotes
            form={form.data}
            blank={job ? undefined : { ...form.data, ...BLANK }}
            onTake={(data) => {
              form.setData(data)
              setDraftsTaken((count) => count + 1)
            }}
          />
        </div>
      ) : null}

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
          {props.isHouse ? (
            <ClientField
              value={form.data.client}
              onChange={(client) => form.setData('client', client)}
              error={form.errors.client}
            />
          ) : null}
          <DescriptionEditor
            // Back to the text when a draft arrives, the preview is of the old one.
            key={draftsTaken}
            value={form.data.description}
            onChange={(value) => form.setData('description', value)}
            error={form.errors.description}
          />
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
          <SkillRequirements
            tags={form.data.tags}
            value={form.data.requirements}
            onChange={(requirements) => form.setData('requirements', requirements)}
            errors={form.errors as Record<string, string>}
          />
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

        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Screening questions</h2>
          <p className="mb-4 text-xs text-slate-500">
            Up to 10 questions candidates answer when they apply. Removing a question also removes
            the answers already given to it.
          </p>
          <QuestionsEditor
            value={form.data.questions}
            onChange={(questions) => form.setData('questions', questions)}
            errors={form.errors as Record<string, string>}
          />
        </Card>

        {job && props.interviewsAvailable ? (
          <Card>
            <h2 className="mb-1 text-sm font-semibold text-slate-700">Interview</h2>
            <p className="text-sm text-slate-600">
              An AI model can interview the applicants in writing, about topics you choose.{' '}
              <Link
                href={`/employer/jobs/${job.id}/interview`}
                className="text-brand-700 underline"
              >
                Set up the interview
              </Link>
            </p>
          </Card>
        ) : null}

        <ExerciseSetup jobId={job?.id} available={props.exercisesAvailable} />
        <CaseSetup jobId={job?.id} />
        {job ? <VideoQuestionsHint jobId={job.id} /> : null}
        {job ? <ReferralSetup jobId={job.id} /> : null}

        {props.identityChecks ? (
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-slate-700">Identity</h2>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                name="asksIdentity"
                className="mt-1"
                checked={form.data.asksIdentity}
                onChange={(e) => form.setData('asksIdentity', e.target.checked)}
              />
              <span>
                Ask applicants to have their identity verified
                <span className="block text-xs text-slate-500">
                  The advert and the application form mention it. Everyone can still apply; you see
                  on each application whether an identity provider checked the person.
                </span>
              </span>
            </label>
          </Card>
        ) : null}

        {gaps.length > 0 ? (
          <Alert kind="info">
            Before this advert can be published, fill in or delete: {listGaps(gaps)}
          </Alert>
        ) : null}
        <Button disabled={form.processing}>{job ? 'Save changes' : 'Save draft'}</Button>
      </form>

      {props.canDraft ? (
        <div className="mt-6">
          <CheckAdvert form={form.data} />
        </div>
      ) : null}
      {job && props.managers?.length ? (
        <div className="mt-6">
          <HiringManagers jobId={job.id} managers={props.managers} />
        </div>
      ) : null}
    </AppLayout>
  )
}
