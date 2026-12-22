import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, TextArea } from '~/components/ui'
import {
  ApplicationPreferences,
  applicationPreferencesPayload,
  preferencesForm,
  type PreferencesForm,
} from '~/components/work_preferences'
import { AttachInterviews, type AttachableInterview } from '~/components/general_attachments'
import type { PreferenceAnswers } from '@domain/availability'
import type { SalaryRange } from '@domain/salary'

type Question = { id: number; prompt: string; kind: 'text' | 'yes_no'; required: boolean }

type Props = {
  job: {
    id: number
    title: string
    path: string
    company: string
    salary: SalaryRange
    questions: Question[]
  }
  profileCv: { name: string; url: string } | null
  profileComplete: boolean
  preferences: PreferenceAnswers | null
  // Null while identity checks are switched off.
  identity: { asked: boolean; verified: boolean } | null
  generalInterviews: AttachableInterview[]
}

export default function Apply(props: Props) {
  const { job, profileCv, profileComplete, preferences, identity } = props
  const form = useForm<{
    coverLetter: string
    useProfileCv: boolean
    cv: File | null
    answers: Record<string, string>
    preferences: PreferencesForm
    generalInterviews: string[]
  }>({
    coverLetter: '',
    useProfileCv: !!profileCv,
    cv: null,
    answers: {},
    preferences: preferencesForm(preferences),
    generalInterviews: [],
  })
  const errors = form.errors as Record<string, string>

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      coverLetter: data.coverLetter || undefined,
      useProfileCv: data.cv ? false : data.useProfileCv,
      ...(data.cv ? { cv: data.cv } : {}),
      answers: data.answers,
      preferences: applicationPreferencesPayload(data.preferences),
      generalInterviews: data.generalInterviews,
    }))
    form.post(`${job.path}/apply`, { forceFormData: true })
  }

  const setAnswer = (id: number, value: string) =>
    form.setData('answers', { ...form.data.answers, [`q${id}`]: value })

  return (
    <AppLayout title={`Apply: ${job.title}`}>
      <Link href={job.path} className="text-sm text-brand-700 hover:underline">
        Back to the advert
      </Link>
      <h1 className="mb-1 text-2xl font-semibold">Apply for {job.title}</h1>
      <p className="mb-6 text-slate-600">{job.company}</p>

      {profileComplete ? null : (
        <p className="mb-4 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Employers see your headline and phone number from your{' '}
          <Link href="/profile" className="underline">
            profile
          </Link>
          . Yours has none yet; you can still apply without them.
        </p>
      )}
      {identity?.asked && !identity.verified ? (
        <p className="mb-4 rounded-md bg-slate-100 px-4 py-3 text-sm text-slate-800">
          {job.company} would like applicants to have their identity verified. You can do that on
          your{' '}
          <Link href="/profile" className="underline">
            profile
          </Link>
          , before or after you apply. It is not required.
        </p>
      ) : null}
      <form onSubmit={submit} className="space-y-6">
        <Card className="space-y-3">
          <h2 className="font-semibold">CV</h2>
          {profileCv ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={form.data.useProfileCv && !form.data.cv}
                disabled={!!form.data.cv}
                onChange={(e) => form.setData('useProfileCv', e.target.checked)}
              />
              Send the CV from my profile (
              <a href={profileCv.url} className="text-brand-700 underline">
                {profileCv.name}
              </a>
              )
            </label>
          ) : null}
          <Field
            label={profileCv ? 'Or upload another one' : 'Upload your CV'}
            name="cv"
            error={errors.cv}
            hint="PDF only, up to 5 MB."
          >
            <input
              id="cv"
              name="cv"
              type="file"
              accept="application/pdf,.pdf"
              className="block text-sm"
              onChange={(e) => form.setData('cv', e.target.files?.[0] ?? null)}
            />
          </Field>
        </Card>

        <Card>
          <Field
            label="Cover letter (optional)"
            name="coverLetter"
            error={errors.coverLetter}
            hint="A few lines on why this job, and anything the CV does not say."
          >
            <TextArea
              name="coverLetter"
              rows={8}
              value={form.data.coverLetter}
              onChange={(e) => form.setData('coverLetter', e.target.value)}
            />
          </Field>
        </Card>

        {job.questions.length > 0 ? (
          <Card className="space-y-4">
            <h2 className="font-semibold">Questions from {job.company}</h2>
            {job.questions.map((question) => {
              const name = `answers.${question.id}`
              const label = question.prompt + (question.required ? '' : ' (optional)')
              return question.kind === 'yes_no' ? (
                <fieldset key={question.id}>
                  <legend className="text-sm font-medium text-slate-700">{label}</legend>
                  <div className="mt-1 flex gap-6 text-sm">
                    {['yes', 'no'].map((value) => (
                      <label key={value} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name={name}
                          value={value}
                          checked={form.data.answers[`q${question.id}`] === value}
                          onChange={() => setAnswer(question.id, value)}
                        />
                        {value === 'yes' ? 'Yes' : 'No'}
                      </label>
                    ))}
                  </div>
                  {errors[name] ? <p className="text-sm text-red-700">{errors[name]}</p> : null}
                </fieldset>
              ) : (
                <Field key={question.id} label={label} name={name} error={errors[name]}>
                  <TextArea
                    name={name}
                    rows={3}
                    value={form.data.answers[`q${question.id}`] ?? ''}
                    onChange={(e) => setAnswer(question.id, e.target.value)}
                  />
                </Field>
              )
            })}
          </Card>
        ) : null}

        <ApplicationPreferences
          company={job.company}
          salary={job.salary}
          value={form.data.preferences}
          errors={errors}
          onChange={(value) => form.setData('preferences', value)}
        />

        <AttachInterviews
          company={job.company}
          choices={props.generalInterviews}
          value={form.data.generalInterviews}
          error={errors.generalInterviews}
          onChange={(value) => form.setData('generalInterviews', value)}
        />

        <p className="text-xs text-slate-500">
          {job.company} sees your name, email, phone, headline, CV, cover letter, answers, the
          preferences above, and the skills, experience and education from your profile as they are
          now. You can withdraw the application later.
          {identity
            ? ' They also see if your identity is verified, but not if a check failed.'
            : null}
        </p>
        <Button disabled={form.processing}>Send application</Button>
      </form>
    </AppLayout>
  )
}
