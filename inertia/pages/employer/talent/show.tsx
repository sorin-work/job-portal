import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import TalentProfile from '~/components/talent_profile'
import { Button, Card, Field, Select, TextArea } from '~/components/ui'
import { CONTACT_LIMITS } from '@domain/contact_requests'
import type { PublicCandidate } from '@domain/talent'

type Props = {
  candidate: PublicCandidate
  /** Why this company cannot ask at all. */
  problem: string | null
  adverts: Array<{ id: number; title: string }>
}

function AskForm(props: { candidateId: string; adverts: Props['adverts'] }) {
  const form = useForm({ jobId: String(props.adverts[0].id), message: '' })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/employer/talent/${props.candidateId}/requests`, { preserveScroll: true })
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="About which advert" name="jobId" error={form.errors.jobId}>
        <Select
          name="jobId"
          value={form.data.jobId}
          onChange={(e) => form.setData('jobId', e.target.value)}
        >
          {props.adverts.map((job) => (
            <option key={job.id} value={job.id}>
              {job.title}
            </option>
          ))}
        </Select>
      </Field>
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
        They have {CONTACT_LIMITS.answerDays} days to answer. If they say yes, you see their name
        and email. Your company can send {CONTACT_LIMITS.perDay} requests a day, one per person and
        advert, and none for half a year after a no.
      </p>
      <Button disabled={form.processing}>Ask to talk</Button>
    </form>
  )
}

export default function TalentShow({ candidate, problem, adverts }: Props) {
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
            <h2 className="mb-3 font-semibold">Ask to talk</h2>
            {problem || adverts.length === 0 ? (
              <p className="text-sm text-slate-700">
                {problem ?? 'Your company asked them about every open advert already.'}{' '}
                <Link href="/employer/contact-requests" className="text-brand-700 underline">
                  Contact requests
                </Link>
              </p>
            ) : (
              <AskForm candidateId={candidate.id} adverts={adverts} />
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
