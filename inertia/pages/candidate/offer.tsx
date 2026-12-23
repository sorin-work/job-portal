import { Link, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import {
  OfferDocument,
  OfferSignature,
  OtherOffers,
  moment,
  postOnce,
  type OfferDocumentData,
  type OfferHistory,
  type OfferLine,
} from '~/components/offer'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import { ANSWER_REFUSALS, OFFER_LIMITS, type OfferState } from '@domain/offer'

type Props = {
  offer: OfferHistory & {
    id: number
    state: OfferState
    declineReason: string | null
    replaced: boolean
    byCandidate: boolean
  }
  document: OfferDocumentData
  application: { id: number; status: string; job: string }
  others: OfferLine[]
  emailConfirmed: boolean
  provider: string | null
}

function AcceptHere({ offer, document }: Props) {
  const form = useForm({ agree: false, name: '', hash: offer.hash ?? '' })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(`/offers/${offer.id}/accept`)
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="agree"
            className="mt-1"
            checked={form.data.agree}
            onChange={(event) => form.setData('agree', event.target.checked)}
            aria-describedby={form.errors.agree ? 'agree-error' : undefined}
          />
          <span>{document.statement}</span>
        </label>
        {form.errors.agree ? (
          <p id="agree-error" className="mt-1 text-sm text-red-700">
            {form.errors.agree}
          </p>
        ) : null}
      </div>
      <Field label="Your full name" name="name" error={form.errors.name}>
        <TextInput
          name="name"
          autoComplete="name"
          maxLength={160}
          value={form.data.name}
          onChange={(event) => form.setData('name', event.target.value)}
          required
        />
      </Field>
      {form.errors.hash ? <p className="text-sm text-red-700">Please reload the page.</p> : null}
      <Button disabled={form.processing || !form.data.agree || !form.data.name.trim()}>
        Accept the offer
      </Button>
      <p className="text-xs text-slate-500">
        We keep exactly this text, the time and the name you type. That is a simple electronic
        acceptance and not a qualified electronic signature. Some contracts need one, or paper; ask
        the company if you are not sure. We do not check whether an offer is fair or legal.
      </p>
    </form>
  )
}

function AcceptElsewhere({ offer, provider }: Props) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-700">
        This offer is signed at {provider}. The offer, your name and your email address are sent
        there when you press the button.
      </p>
      <Button
        type="button"
        disabled={busy}
        onClick={() => postOnce(`/offers/${offer.id}/sign`, {}, setBusy)}
      >
        Go to {provider}
      </Button>
    </div>
  )
}

function Decline({ offer }: Props) {
  const [open, setOpen] = useState(false)
  const form = useForm({ reason: '' })
  if (!open) {
    return (
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        Decline the offer
      </Button>
    )
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        form.post(`/offers/${offer.id}/decline`)
      }}
    >
      <Field
        label="Why? (optional)"
        name="reason"
        error={form.errors.reason}
        hint="The company can read it. You cannot take a no back; the company can make another offer."
      >
        <TextArea
          name="reason"
          rows={3}
          maxLength={OFFER_LIMITS.reason}
          value={form.data.reason}
          onChange={(event) => form.setData('reason', event.target.value)}
        />
      </Field>
      <div className="flex gap-3">
        <Button variant="danger" disabled={form.processing}>
          Decline
        </Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
          Go back
        </Button>
      </div>
    </form>
  )
}

/** What there is to say when it cannot be accepted, or was. */
function Note({ offer, others }: Props) {
  if (offer.state === 'open') return null
  const newer = others.find((other) => other.state === 'open')
  const text =
    offer.state === 'accepted'
      ? `You accepted this offer on ${moment(offer.acceptedAt!)}.`
      : offer.state === 'called_off'
        ? 'You accepted this offer. The company says that it does not hold any more. If this surprises you, talk to the company: this note alone does not end an agreement.'
        : offer.byCandidate
          ? 'You withdrew your application, and this offer ended with it.'
          : offer.replaced
            ? 'The company has replaced this offer with a newer one, so it cannot be accepted any more.'
            : ANSWER_REFUSALS[offer.state]
  return (
    <div className="mb-6">
      <Alert kind={offer.state === 'accepted' ? 'success' : 'info'}>
        {text}{' '}
        {newer ? (
          <Link href={`/offers/${newer.id}`} className="font-medium underline">
            See the offer that counts now
          </Link>
        ) : null}
      </Alert>
    </div>
  )
}

export default function CandidateOffer(props: Props) {
  const { offer, document, application } = props
  const answerable = offer.state === 'open' || offer.state === 'hold'
  return (
    <AppLayout title={`Offer from ${document.company}`}>
      <Link
        href={`/applications/${application.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        Your application for {application.job}
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">Offer from {document.company}</h1>
      <Note {...props} />
      <div className="space-y-6">
        <Card>
          <OfferDocument document={document} />
          <OfferSignature offer={offer} document={document} provider={props.provider} />
        </Card>
        {answerable ? (
          <Card>
            <h2 className="mb-4 text-lg font-semibold">Your answer</h2>
            {offer.state !== 'open' ? null : !props.emailConfirmed ? (
              <p className="text-sm text-slate-700">
                Before you can accept,{' '}
                <Link href="/verify-email" className="text-brand-700 underline">
                  confirm your email address
                </Link>
                . The company has to know that this account is yours.
              </p>
            ) : props.provider ? (
              <AcceptElsewhere {...props} />
            ) : (
              <AcceptHere {...props} />
            )}
            <div className="mt-6 border-t border-slate-200 pt-4">
              <Decline {...props} />
            </div>
          </Card>
        ) : null}
        <p className="flex flex-wrap gap-6 text-sm">
          {offer.acceptedAt ? (
            <Link href={`/offers/${offer.id}/print`} className="text-brand-700 underline">
              Print it
            </Link>
          ) : null}
          <a href={`/offers/${offer.id}/record`} className="text-brand-700 underline">
            Download the record
          </a>
        </p>
        <OtherOffers offers={props.others} base="/offers" />
      </div>
    </AppLayout>
  )
}
