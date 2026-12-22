import { Link, router, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card } from '~/components/ui'
import { ClientNote, HouseMark, HouseReaders } from '~/components/house'
import InvitationAnswer, { type InvitationForm } from '~/components/invitation_answer'
import ShareChoices from '~/components/share_choices'
import StatusBadge from '~/components/status_badge'
import type { CandidateRequest } from '~/pages/candidate/contact_requests'
import { CONTACT_LABELS, isInvitation } from '@domain/contact_requests'

type Props = {
  request: CandidateRequest
  /** Null for a request to talk. */
  invitation: InvitationForm | null
  mine: { name: string; email: string; phone: string | null; cvName: string | null }
}

function TalkAnswer({ request, mine }: Props) {
  const form = useForm({ phone: false, cv: false })
  const { company } = request

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/contact-requests/${request.id}/accept`, { preserveScroll: true })
  }

  return (
    <form onSubmit={submit} className="space-y-3 text-sm">
      <h2 className="text-base font-semibold">Would you like to talk?</h2>
      <p>
        If you say yes, {company.name} gets your name ({mine.name}) and your email address (
        {mine.email}).
      </p>
      <ShareChoices
        phone={mine.phone}
        cvName={mine.cvName}
        value={form.data}
        onChange={(value) => form.setData(value)}
      />
      <p className="text-slate-600">
        They keep what you share, also if you switch the search off later, until you delete your
        account. Saying yes is not an application; you can still apply for the job.
      </p>
      <Button disabled={form.processing}>Yes, share and talk</Button>
    </form>
  )
}

function Answer(props: Props) {
  const { request, invitation, mine } = props

  return (
    <>
      {!request.job.isOpen ? (
        <Card>
          <p className="text-sm text-slate-700">
            The advert is not open at the moment, so there is nothing to say yes to.
          </p>
        </Card>
      ) : invitation ? (
        <>
          <InvitationAnswer
            requestId={request.id}
            company={request.company.name}
            interview={request.kind === 'interview'}
            form={invitation}
            mine={mine}
          />
          <HouseReaders company={request.company.name} isHouse={request.company.isHouse} />
        </>
      ) : (
        <Card>
          <TalkAnswer {...props} />
        </Card>
      )}
      <Card>
        <h2 className="mb-2 font-semibold">Or say no</h2>
        <p className="mb-3 text-sm text-slate-600">
          They see "Not interested" and nothing else, and cannot ask you again for half a year.
          {invitation?.applied ? ' Your application is not touched by it.' : ''}
        </p>
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            router.post(`/contact-requests/${request.id}/decline`, {}, { preserveScroll: true })
          }
        >
          No, thank you
        </Button>
      </Card>
    </>
  )
}

export default function ContactRequestPage(props: Props) {
  const { request } = props
  return (
    <AppLayout title={`${request.company.name}: ${request.job.title}`}>
      <Link href="/contact-requests" className="text-sm text-brand-700 hover:underline">
        Contact requests
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold break-words">
          {request.company.name}{' '}
          {isInvitation(request.kind) ? 'invites you to apply' : 'would like to talk'}
          <HouseMark company={request.company} />
        </h1>
        <StatusBadge status={request.status} label={CONTACT_LABELS[request.status]} />
      </div>
      <div className="space-y-6">
        <Card>
          <p className="text-sm text-slate-600">
            About{' '}
            {request.job.path ? (
              <Link href={request.job.path} className="text-brand-700 underline">
                {request.job.title}
              </Link>
            ) : (
              request.job.title
            )}
            , {isInvitation(request.kind) ? 'invited' : 'asked'} on{' '}
            {new Date(request.createdAt).toLocaleDateString()}
            {request.status === 'pending'
              ? `, open until ${new Date(request.expiresAt).toLocaleDateString()}`
              : ''}
          </p>
          <ClientNote company={request.company.name} client={request.job.client} />
          <p className="mt-3 text-sm break-words whitespace-pre-line text-slate-800">
            {request.message}
          </p>
        </Card>
        {request.status === 'pending' ? <Answer {...props} /> : null}
        {request.shared ? (
          <Card>
            <h2 className="mb-2 font-semibold">What you shared</h2>
            <ul className="space-y-1 text-sm">
              <li>{request.shared.name}</li>
              <li>{request.shared.email}</li>
              {request.shared.phone ? <li>{request.shared.phone}</li> : null}
              {request.shared.cv ? (
                <li>
                  <a href={request.shared.cv.url} className="text-brand-700 underline">
                    {request.shared.cv.name}
                  </a>
                </li>
              ) : null}
            </ul>
            {request.applicationId ? (
              <p className="mt-3 text-sm">
                The rest is in{' '}
                <Link
                  href={`/applications/${request.applicationId}`}
                  className="text-brand-700 underline"
                >
                  your application
                </Link>
                .
              </p>
            ) : null}
          </Card>
        ) : null}
        {request.status === 'declined' || request.status === 'ended' ? (
          <Alert kind="info">This request shared nothing with the company.</Alert>
        ) : null}
      </div>
    </AppLayout>
  )
}
