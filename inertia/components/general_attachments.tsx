import { Link, router } from '@inertiajs/react'
import { Button, Card } from '~/components/ui'

const date = (value: string) => new Date(value).toLocaleDateString()

const WHAT_THEY_SEE =
  'the questions, your answers and the scores an AI model suggests for each topic'

/** The card on the profile, with the way to the page of its own. */
export function GeneralInterviewsLink(props: {
  interviews: { valid: string[]; running: boolean } | null
}) {
  const { interviews } = props
  if (!interviews) return null
  return (
    <Card className="mt-6">
      <h2 className="mb-1 text-lg font-semibold">General interviews</h2>
      <p className="mb-3 text-sm text-slate-600">
        Take a written interview about your field once, and attach it to the applications you like.{' '}
        {interviews.running
          ? 'You have one that is not finished.'
          : interviews.valid.length
            ? `Valid now: ${interviews.valid.join(', ')}.`
            : 'You have none that is valid.'}
      </p>
      <Link
        href="/profile/interviews"
        className="text-sm font-medium text-brand-700 underline hover:no-underline"
      >
        Your general interviews
      </Link>
    </Card>
  )
}

export type AttachableInterview = {
  field: string
  label: string
  finishedAt: string
  validUntil: string
}

/** On the form of a new application. Nothing is ticked from the start. */
export function AttachInterviews(props: {
  company: string
  choices: AttachableInterview[]
  value: string[]
  error?: string
  onChange: (value: string[]) => void
}) {
  const { company, choices, value, error, onChange } = props
  if (choices.length === 0) return null
  return (
    <Card>
      <fieldset aria-describedby={error ? 'generalInterviews-error' : undefined}>
        <legend className="font-semibold">Attach a general interview (optional)</legend>
        <p className="mt-1 mb-3 text-sm text-slate-600">
          If you tick one, the team of {company} can read {WHAT_THEY_SEE}. If you take it again
          while the application is open, they see the new one instead. If you do not, they are not
          told that you have one. You can change this later on the application.
        </p>
        <div className="space-y-2">
          {choices.map((choice) => (
            <label key={choice.field} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={value.includes(choice.field)}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...value, choice.field]
                      : value.filter((field) => field !== choice.field)
                  )
                }
              />
              <span>
                {choice.label}
                <span className="block text-slate-500">
                  Taken on {date(choice.finishedAt)}, valid until {date(choice.validUntil)}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {error ? (
        <p id="generalInterviews-error" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </Card>
  )
}

export type AttachedInterview = AttachableInterview & {
  attached: boolean
  shown: boolean
}

/** On the candidate's page of an application they have sent. */
export function AttachedInterviews(props: {
  applicationId: number
  company: string
  interviews: AttachedInterview[]
}) {
  const { applicationId, company, interviews } = props
  if (interviews.length === 0) return null
  return (
    <Card>
      <h2 className="mb-2 font-semibold">General interviews</h2>
      <ul className="space-y-4 text-sm">
        {interviews.map(({ field, label, finishedAt, attached, shown }) => {
          const url = `/applications/${applicationId}/general-interviews/${field}`
          return (
            <li key={field}>
              <p className="font-medium text-slate-900">{label}</p>
              <p className="text-slate-600">
                Taken on {date(finishedAt)}.{' '}
                {!attached
                  ? `${company} does not know that you have it.`
                  : shown
                    ? `The team of ${company} can read ${WHAT_THEY_SEE}.`
                    : `It is attached, but ${company} cannot read it at the moment or since the application was closed.`}
              </p>
              <Button
                type="button"
                variant="link"
                aria-label={
                  attached
                    ? `Take the interview ${label} off this application`
                    : `Attach the interview ${label} to this application`
                }
                onClick={() => {
                  if (attached) router.delete(url, { preserveScroll: true })
                  else if (confirm(`Let the team of ${company} read ${WHAT_THEY_SEE}?`)) {
                    router.post(url, {}, { preserveScroll: true })
                  }
                }}
              >
                {attached ? 'Take it off' : 'Attach it'}
              </Button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
