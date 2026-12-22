import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import TalentProfile from '~/components/talent_profile'
import { Button, Card, Field, Select, TextArea } from '~/components/ui'
import { CONTACT_LIMITS, REQUEST_KINDS, type RequestKind } from '@domain/contact_requests'
import type { PublicCandidate } from '@domain/talent'

type Props = {
  candidate: PublicCandidate
  /** Why this company cannot ask at all. */
  problem: string | null
  adverts: Array<{ id: number; title: string; interview: boolean }>
  /** The advert whose shortlist led here. */
  invitingTo: number | null
}

const KINDS: Record<RequestKind, { label: string; hint: string }> = {
  talk: { label: 'Talk to us', hint: 'A yes gives you their name and email.' },
  apply: {
    label: 'Apply for it',
    hint: 'A yes is an application with a copy of their profile. They answer the questions of the advert with it.',
  },
  interview: {
    label: 'Apply and take the interview',
    hint: 'The same, and they can start the written interview of the advert right away.',
  },
}

function AskForm(props: Omit<Props, 'candidate' | 'problem'> & { candidateId: string }) {
  const form = useForm<{ jobId: string; kind: RequestKind; message: string }>({
    jobId: String(props.invitingTo ?? props.adverts[0].id),
    kind: props.invitingTo ? 'apply' : 'talk',
    message: '',
  })
  const advert = props.adverts.find((job) => String(job.id) === form.data.jobId)
  const kinds = REQUEST_KINDS.filter((kind) => kind !== 'interview' || advert?.interview)

  function chooseAdvert(jobId: string) {
    const offers = props.adverts.find((job) => String(job.id) === jobId)?.interview
    form.setData((data) => ({
      ...data,
      jobId,
      kind: data.kind === 'interview' && !offers ? 'apply' : data.kind,
    }))
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/employer/talent/${props.candidateId}/requests`, { preserveScroll: true })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="About which advert" name="jobId" error={form.errors.jobId}>
        <Select name="jobId" value={form.data.jobId} onChange={(e) => chooseAdvert(e.target.value)}>
          {props.adverts.map((job) => (
            <option key={job.id} value={job.id}>
              {job.title}
            </option>
          ))}
        </Select>
      </Field>
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1 font-medium text-slate-700">What do you ask them</legend>
        {kinds.map((kind) => (
          <label key={kind} className="flex items-start gap-2">
            <input
              type="radio"
              name="kind"
              value={kind}
              className="mt-0.5"
              checked={form.data.kind === kind}
              onChange={() => form.setData('kind', kind)}
            />
            <span>
              {KINDS[kind].label}
              <span className="block text-xs text-slate-500">{KINDS[kind].hint}</span>
            </span>
          </label>
        ))}
        {form.errors.kind ? <p className="text-red-700">{form.errors.kind}</p> : null}
      </fieldset>
      <Field
        label="Your message"
        name="message"
        error={form.errors.message}
        hint="Why them, and what would you like to talk about?"
      >
        <TextArea
          name="message"
          rows={6}
          maxLength={CONTACT_LIMITS.message}
          value={form.data.message}
          onChange={(e) => form.setData('message', e.target.value)}
          required
        />
      </Field>
      <p className="text-xs text-slate-500">
        They have {CONTACT_LIMITS.answerDays} days to answer. Before a yes you do not learn who they
        are, also if they are among your applicants. Your company can send {CONTACT_LIMITS.perDay}{' '}
        requests a day, one per person and advert, and none for half a year after a no.
      </p>
      <Button disabled={form.processing}>
        {form.data.kind === 'talk' ? 'Ask to talk' : 'Invite to apply'}
      </Button>
    </form>
  )
}

export default function TalentShow({ candidate, problem, adverts, invitingTo }: Props) {
  return (
    <AppLayout title={candidate.headline ?? 'Talent pool'} wide>
      <Link href="/employer/talent" className="text-sm text-brand-700 hover:underline">
        Talent pool
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">Profile from the talent pool</h1>
      <div className="grid gap-6 md:grid-cols-3">
        <div className="md:col-span-2">
          <Card>
            <TalentProfile candidate={candidate} />
          </Card>
        </div>
        <aside>
          <Card>
            <h2 className="mb-3 font-semibold">Ask or invite</h2>
            {problem || adverts.length === 0 ? (
              <p className="text-sm text-slate-700">
                {problem ?? 'Your company asked them about every open advert already.'}{' '}
                <Link href="/employer/contact-requests" className="text-brand-700 underline">
                  Contact requests
                </Link>
              </p>
            ) : (
              <AskForm candidateId={candidate.id} adverts={adverts} invitingTo={invitingTo} />
            )}
          </Card>
          <p className="mt-3 text-xs text-slate-500">
            [removed] stands for a name or contact details in the text. Opening a profile is noted
            in your company's activity log.
          </p>
        </aside>
      </div>
    </AppLayout>
  )
}
