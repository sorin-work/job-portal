import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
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
import { Alert, Button, Card } from '~/components/ui'
import { OFFER_STATE_LABELS, type OfferState, type WithdrawnBecause } from '@domain/offer'

type Props = {
  offer: OfferHistory & {
    id: number
    state: OfferState
    declineReason: string | null
    withdrawnBecause: WithdrawnBecause | null
  }
  document: OfferDocumentData
  draft: { hash: string; problem: string | null; replaces: boolean } | null
  application: { id: number; name: string; status: string; job: string; deleted: boolean }
  others: OfferLine[]
  provider: string | null
  mayBind: boolean
  can: { send: boolean; withdraw: boolean; callOff: boolean; change: boolean }
}

const WITHDRAWN: Record<WithdrawnBecause, string> = {
  company: 'You withdrew it.',
  replaced: 'A newer version took its place.',
  rejected: 'It ended when you rejected the applicant.',
  application: 'It ended when the candidate withdrew the application.',
}

function describe({ offer, application }: Props): string {
  switch (offer.state) {
    case 'draft':
      return 'This is a draft. The candidate sees nothing of it until it is sent.'
    case 'open':
      return `Sent on ${moment(offer.sentAt!)}. It cannot be edited any more; to change something, write a changed offer.`
    case 'hold':
      return 'The candidate cannot accept it while the advert is hidden or the company is suspended.'
    case 'accepted':
      return application.status === 'hired'
        ? 'The candidate accepted it.'
        : 'The candidate accepted it. The application stays at "Offer" until you move it to "Hired".'
    case 'declined':
      return `The candidate declined it on ${moment(offer.endedAt!)}.`
    case 'withdrawn':
      return WITHDRAWN[offer.withdrawnBecause!]
    case 'expired':
      return 'Nobody answered it in time.'
    case 'called_off':
      return `The candidate accepted it, and you called it off on ${moment(offer.endedAt!)}.`
  }
}

export default function OfferShow(props: Props) {
  const { offer, document, draft, application, can } = props
  const [busy, setBusy] = useState(false)
  const url = `/employer/offers/${offer.id}`
  const form = `/employer/applications/${application.id}/offer`

  return (
    <AppLayout title={`Offer for ${application.name}`} wide>
      <Link
        href={`/employer/applications/${application.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        {application.name}, {application.job}
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">
        Offer for {document.candidate}: {OFFER_STATE_LABELS[offer.state].toLowerCase()}
      </h1>
      <div className="grid gap-6 md:grid-cols-3">
        <Card className="md:col-span-2">
          <OfferDocument document={document} />
          <OfferSignature offer={offer} document={document} provider={props.provider} />
        </Card>
        <aside className="space-y-6">
          <Card>
            <p className="text-sm text-slate-700">{describe(props)}</p>
            {offer.declineReason ? (
              <blockquote className="mt-3 border-l-4 border-slate-200 pl-3 text-sm whitespace-pre-line">
                {offer.declineReason}
              </blockquote>
            ) : null}
            {application.deleted && offer.acceptedAt ? (
              <p className="mt-3 text-sm text-slate-600">
                The candidate has deleted their account. What you agreed on stays here for you.
              </p>
            ) : null}
            {draft ? (
              <div className="mt-4 space-y-3">
                {draft.problem ? <Alert kind="error">{draft.problem}</Alert> : null}
                {draft.replaces ? (
                  <p className="text-sm text-slate-600">
                    Sending it withdraws the offer that is waiting for an answer now.
                  </p>
                ) : null}
                {can.send ? (
                  <Button
                    type="button"
                    disabled={busy || draft.problem !== null}
                    onClick={() => {
                      if (confirm(`Send this offer to ${application.name}?`)) {
                        postOnce(`${url}/send`, { hash: draft.hash }, setBusy)
                      }
                    }}
                  >
                    Send the offer
                  </Button>
                ) : props.mayBind ? null : (
                  <p className="text-sm text-slate-600">
                    An offer binds the company, so an owner has to send it. It then carries their
                    name instead of yours.
                  </p>
                )}
                <div className="flex flex-wrap gap-4">
                  <Link href={form} className="text-sm font-medium text-brand-700 underline">
                    Edit the draft
                  </Link>
                  <button
                    type="button"
                    className="text-sm text-red-700 hover:underline"
                    onClick={() => {
                      if (confirm('Delete this draft?')) router.delete(url)
                    }}
                  >
                    Delete the draft
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex flex-col items-start gap-3">
                {can.change ? (
                  <Link href={form} className="text-sm font-medium text-brand-700 underline">
                    {offer.state === 'open' ? 'Write a changed offer' : 'Write another offer'}
                  </Link>
                ) : null}
                {offer.acceptedAt ? (
                  <Link href={`${url}/print`} className="text-sm text-brand-700 underline">
                    Print it
                  </Link>
                ) : null}
                <a href={`${url}/record`} className="text-sm text-brand-700 underline">
                  Download the record
                </a>
                {can.withdraw ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      if (confirm('Withdraw this offer? The candidate gets an email.')) {
                        postOnce(`${url}/withdraw`, {}, setBusy)
                      }
                    }}
                  >
                    Withdraw the offer
                  </Button>
                ) : null}
                {can.callOff ? (
                  <div>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => {
                        if (
                          confirm(
                            'Note that this offer does not hold any more? The candidate gets an email.'
                          )
                        ) {
                          postOnce(`${url}/call-off`, {}, setBusy)
                        }
                      }}
                    >
                      Call the offer off
                    </Button>
                    <p className="mt-2 text-xs text-slate-500">
                      For when the two of you agreed on something else. It is only a note: whether
                      an agreement can be ended, and how, is not decided here. Afterwards you can
                      send another offer or reject the applicant.
                    </p>
                  </div>
                ) : null}
                {!props.mayBind && (offer.state === 'open' || offer.state === 'accepted') ? (
                  <p className="text-xs text-slate-500">
                    Only owners of the company can take an offer back.
                  </p>
                ) : null}
              </div>
            )}
          </Card>
          <OtherOffers offers={props.others} base="/employer/offers" />
        </aside>
      </div>
    </AppLayout>
  )
}
