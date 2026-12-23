import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import FetchNote from '~/components/fetch_note'
import ScreeningQuestions from '~/components/screening_questions'
import { ClientLine, HouseReaders } from '~/components/house'
import { Button, Card, Field, TextArea } from '~/components/ui'
import {
  ApplicationPreferences,
  applicationPreferencesPayload,
  preferencesForm,
  type PreferencesForm,
} from '~/components/work_preferences'
import { AttachInterviews, type AttachableInterview } from '~/components/general_attachments'
import { FormReferral, type FormReferralData } from '~/components/referrals'
import { FormSource } from '~/components/embedded_jobs'
import type { PreferenceAnswers } from '@domain/availability'
import type { SalaryRange } from '@domain/salary'
import type { QuestionSpec } from '@domain/screening'

type Props = {
  job: {
    id: number
    title: string
    path: string
    company: string
    isHouse: boolean
    client: string | null
    salary: SalaryRange
    questions: QuestionSpec[]
  }
  profileCv: { name: string; url: string } | null
  profileComplete: boolean
  preferences: PreferenceAnswers | null
  // Null while identity checks are switched off.
  identity: { asked: boolean; verified: boolean } | null
  generalInterviews: AttachableInterview[]
  referral: FormReferralData | null
  fromSite: boolean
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
    referral: boolean
    fromSite: boolean
  }>({
    coverLetter: '',
    useProfileCv: !!profileCv,
    cv: null,
    answers: {},
    preferences: preferencesForm(preferences),
    generalInterviews: [],
    referral: props.referral !== null && props.referral.problem === null,
    fromSite: props.fromSite,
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
      referral: data.referral,
      fromSite: data.fromSite,
    }))
    form.post(`${job.path}/apply`, { forceFormData: true })
  }

  return (
    <AppLayout title={`Apply: ${job.title}`}>
      <Link href={job.path} className="text-sm text-brand-700 hover:underline">
        Back to the advert
      </Link>
      <h1 className="mb-1 text-2xl font-semibold">Apply for {job.title}</h1>
      <div className="mb-6">
        <p className="text-slate-600">{job.company}</p>
        <ClientLine client={job.client} />
      </div>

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

        <ScreeningQuestions
          company={job.company}
          questions={job.questions}
          answers={form.data.answers}
          errors={errors}
          onChange={(answers) => form.setData('answers', answers)}
        />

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

        <FormReferral
          company={job.company}
          referral={props.referral}
          value={form.data.referral}
          onChange={(value) => form.setData('referral', value)}
        />
        <FormSource
          company={job.company}
          asked={props.fromSite}
          value={form.data.fromSite}
          onChange={(value) => form.setData('fromSite', value)}
        />

        <p className="text-xs text-slate-500">
          {job.company} sees your name, email, phone, headline, CV, cover letter, answers, the
          preferences above, and the skills, experience, education and links from your profile as
          they are now, with the skill tests you show. You can withdraw the application later.
          {identity
            ? ' They also see if your identity is verified, but not if a check failed.'
            : null}
        </p>
        <FetchNote company={job.company} />
        <HouseReaders company={job.company} isHouse={job.isHouse} />
        <Button disabled={form.processing}>Send application</Button>
      </form>
    </AppLayout>
  )
}
