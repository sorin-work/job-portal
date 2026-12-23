import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import FetchNote from '~/components/fetch_note'
import ScreeningQuestions from '~/components/screening_questions'
import ShareChoices from '~/components/share_choices'
import { Button, Card, Field, TextArea } from '~/components/ui'
import {
  ApplicationPreferences,
  applicationPreferencesPayload,
  preferencesForm,
  type PreferencesForm,
} from '~/components/work_preferences'
import { isActive, type STAGE_LABELS } from '@domain/pipeline'
import type { PreferenceAnswers } from '@domain/availability'
import type { SalaryRange } from '@domain/salary'
import type { QuestionSpec } from '@domain/screening'

export type InvitationForm = {
  /** The application they sent for this advert before. */
  applied: {
    id: number
    status: keyof typeof STAGE_LABELS
    statusLabel: string
    createdAt: string
    hasInterview: boolean
  } | null
  questions: QuestionSpec[]
  preferences: PreferenceAnswers | null
  salary: SalaryRange
}

type Props = {
  requestId: number
  company: string
  /** The invitation is for the written interview too. */
  interview: boolean
  form: InvitationForm
  mine: { name: string; email: string; phone: string | null; cvName: string | null }
}

function InterviewNote({ company }: { company: string }) {
  return (
    <p className="text-slate-700">
      Next comes a written interview in which an AI model asks the questions and people at {company}{' '}
      read your answers. It does not start by itself: you read how it works first, have two weeks
      for it, and can ask for a person instead.
    </p>
  )
}

/**
 * A yes to an invitation when they had applied already. It sends nothing new;
 * it tells the company that the profile it found is this applicant.
 */
function AnswerWithApplication(props: Props) {
  const { company, mine } = props
  const applied = props.form.applied!
  const form = useForm({})

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/contact-requests/${props.requestId}/accept`)
  }

  return (
    <Card>
      <form onSubmit={submit} className="space-y-3 text-sm">
        <h2 className="text-base font-semibold">Would you like to say who you are?</h2>
        <p>
          You{' '}
          <Link href={`/applications/${applied.id}`} className="text-brand-700 underline">
            applied for this job
          </Link>{' '}
          on {new Date(applied.createdAt).toLocaleDateString()} ({applied.statusLabel}). {company}{' '}
          does not know that this profile is yours.
        </p>
        <p>
          If you say yes, they learn that it is, with your name ({mine.name}) and email address (
          {mine.email}). Your application stays as it is and there will be no second one.
        </p>
        {props.interview && !applied.hasInterview && isActive(applied.status) ? (
          <InterviewNote company={company} />
        ) : null}
        <Button disabled={form.processing}>Yes, tell them it is me</Button>
      </form>
    </Card>
  )
}

function AnswerWithForm(props: Props) {
  const { company, mine } = props
  const form = useForm<{
    phone: boolean
    cv: boolean
    coverLetter: string
    answers: Record<string, string>
    preferences: PreferencesForm
  }>({
    phone: false,
    cv: false,
    coverLetter: '',
    answers: {},
    preferences: preferencesForm(props.form.preferences),
  })
  const errors = form.errors as Record<string, string>

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      ...data,
      coverLetter: data.coverLetter || undefined,
      preferences: applicationPreferencesPayload(data.preferences),
    }))
    form.post(`/contact-requests/${props.requestId}/accept`, { preserveScroll: 'errors' })
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Card className="space-y-3 text-sm">
        <h2 className="text-base font-semibold">Would you like to apply?</h2>
        <p>
          A yes is your application for this job. {company} gets your name ({mine.name}), your email
          address ({mine.email}), your headline, and the skills, experience and education from{' '}
          <Link href="/profile" className="text-brand-700 underline">
            your profile
          </Link>{' '}
          as they are now, with the names of your employers and schools.
        </p>
        <ShareChoices
          phone={mine.phone}
          cvName={mine.cvName}
          value={form.data}
          onChange={(value) => form.setData((data) => ({ ...data, ...value }))}
        />
        {props.interview ? <InterviewNote company={company} /> : null}
      </Card>
      <ScreeningQuestions
        company={company}
        questions={props.form.questions}
        answers={form.data.answers}
        errors={errors}
        onChange={(answers) => form.setData('answers', answers)}
      />
      <Card>
        <Field label="A few words to them (optional)" name="coverLetter" error={errors.coverLetter}>
          <TextArea
            name="coverLetter"
            rows={5}
            maxLength={5000}
            value={form.data.coverLetter}
            onChange={(e) => form.setData('coverLetter', e.target.value)}
          />
        </Field>
      </Card>
      <ApplicationPreferences
        company={company}
        salary={props.form.salary}
        value={form.data.preferences}
        errors={errors}
        onChange={(value) => form.setData('preferences', value)}
      />
      <p className="text-sm text-slate-600">
        You can withdraw the application later. They keep your name and email address until you
        delete your account.
      </p>
      <FetchNote company={company} />
      <Button disabled={form.processing}>Yes, apply</Button>
    </form>
  )
}

/** The yes to an invitation to apply. The no is the same as for every request. */
export default function InvitationAnswer(props: Props) {
  return props.form.applied ? <AnswerWithApplication {...props} /> : <AnswerWithForm {...props} />
}
