import { Link, router } from '@inertiajs/react'
import { Card } from '~/components/ui'
import { OFFER_STATE_LABELS, type OfferState } from '@domain/offer'

/** An offer as both sides read it. */
export type OfferDocumentData = {
  version: number
  company: string
  client: string | null
  candidate: string
  sentBy: string
  role: string
  terms: Array<{ label: string; value: string }>
  validUntil: string
  html: string
  statement: string
}

export type OfferHistory = {
  hash: string | null
  sentAt: string | null
  acceptedAt: string | null
  endedAt: string | null
  signedName: string | null
  typed: boolean
}

export type OfferLine = {
  id: number
  version: number | null
  state: OfferState
  validUntil: string
}

export const moment = (value: string) => new Date(value).toLocaleString()

/** The terms and the text, on the preview, on both sides' pages and on paper. */
export function OfferDocument({ document }: { document: OfferDocumentData }) {
  return (
    <article>
      <p className="mb-4 text-sm text-slate-600">
        Offer from <strong>{document.company}</strong>
        {document.client ? ` (for ${document.client})` : ''} to{' '}
        <strong>{document.candidate}</strong>, version {document.version}. For the company:{' '}
        {document.sentBy}.
      </p>
      <dl className="mb-6 grid gap-x-6 gap-y-3 rounded-md bg-slate-50 p-4 text-sm sm:grid-cols-2">
        {document.terms.map((term) => (
          <div key={term.label}>
            <dt className="text-slate-500">{term.label}</dt>
            <dd className="font-medium">{term.value}</dd>
          </div>
        ))}
        <div className="sm:col-span-2">
          <dt className="text-slate-500">Can be accepted until</dt>
          <dd className="font-medium">The end of {document.validUntil}</dd>
        </div>
      </dl>
      <div
        className="prose-job space-y-3 text-slate-800"
        dangerouslySetInnerHTML={{ __html: document.html }}
      />
    </article>
  )
}

/** How it was accepted, without making more of it than it is. */
export function OfferSignature(props: {
  offer: OfferHistory
  document: OfferDocumentData
  provider: string | null
}) {
  const { offer, document } = props
  if (!offer.acceptedAt) return null
  return (
    <section className="mt-6 border-t border-slate-200 pt-4 text-sm">
      <h2 className="mb-2 font-semibold">Acceptance</h2>
      <p>
        {document.candidate} accepted this offer on{' '}
        {new Date(offer.acceptedAt).toLocaleString('en-GB', {
          dateStyle: 'long',
          timeStyle: 'medium',
          timeZone: 'UTC',
        })}{' '}
        UTC and signed with the name <strong>{offer.signedName}</strong>.
      </p>
      <p className="mt-1 text-slate-600">“{document.statement}”</p>
      <p className="mt-2 text-xs text-slate-500">
        {offer.typed
          ? 'Accepted on this site: signed in to the account with a confirmed email address, ticked the sentence above and typed the name. This is a simple electronic acceptance, not a qualified electronic signature.'
          : `Signed at ${props.provider}, which told this site.`}
      </p>
      <p className="mt-2 text-xs break-all text-slate-500">
        SHA-256 of the record: <code>{offer.hash}</code>
      </p>
    </section>
  )
}

/** The other versions, for whoever wonders what changed. */
export function OtherOffers({ offers, base }: { offers: OfferLine[]; base: string }) {
  if (offers.length === 0) return null
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Other versions</h2>
      <OfferLines offers={offers} base={base} />
    </Card>
  )
}

function OfferLines({ offers, base }: { offers: OfferLine[]; base: string }) {
  return (
    <ul className="space-y-1 text-sm">
      {offers.map((offer) => (
        <li key={offer.id}>
          <Link href={`${base}/${offer.id}`} className="text-brand-700 underline">
            {offer.version === null ? 'Draft' : `Version ${offer.version}`}
          </Link>
          {offer.version === null ? null : (
            <span className="text-slate-600"> {OFFER_STATE_LABELS[offer.state].toLowerCase()}</span>
          )}
        </li>
      ))}
    </ul>
  )
}

export type TeamOffers = { canDraft: boolean; offers: OfferLine[] }

/** On the applicant's page. */
export function OffersCard(props: { applicationId: number; offers: TeamOffers }) {
  const { canDraft, offers } = props.offers
  if (!canDraft && offers.length === 0) return null
  const hasDraft = offers.some((offer) => offer.state === 'draft')
  const isOut = offers.some((offer) => offer.state === 'open' || offer.state === 'hold')
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Offer</h2>
      {offers.length ? (
        <OfferLines offers={offers} base="/employer/offers" />
      ) : (
        <p className="text-sm text-slate-600">
          Write down role, pay and first day, and the candidate can accept them here. You can also
          agree in another way and move the applicant yourself.
        </p>
      )}
      {canDraft ? (
        <Link
          href={`/employer/applications/${props.applicationId}/offer`}
          className="mt-3 inline-block text-sm font-medium text-brand-700 underline"
        >
          {hasDraft
            ? 'Edit the draft'
            : isOut
              ? 'Write a changed offer'
              : offers.length
                ? 'Write another offer'
                : 'Write an offer'}
        </Link>
      ) : null}
    </Card>
  )
}

/** On the candidate's page of an application. */
export function OfferNote({ offer }: { offer: OfferLine | null }) {
  if (!offer) return null
  const text = {
    draft: '',
    open: `The company has made you an offer. You can answer until the end of ${offer.validUntil}.`,
    hold: 'The company has made you an offer. It is on hold at the moment.',
    accepted:
      'You have accepted the offer of the company. Withdrawing the application would not undo that; talk to the company if something has changed.',
    declined: 'You have declined the offer of the company.',
    withdrawn: 'The company made you an offer, which does not count any more.',
    expired: 'The company made you an offer. The time to answer it is over.',
    called_off: 'You accepted an offer. The company says that it does not hold any more.',
  }[offer.state]
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Offer</h2>
      <p className="mb-3 text-sm text-slate-600">{text}</p>
      <Link href={`/offers/${offer.id}`} className="text-sm font-medium text-brand-700 underline">
        {offer.state === 'open' ? 'Read and answer the offer' : 'See the offer'}
      </Link>
    </Card>
  )
}

/** On the company page. */
export function OfferTemplatesLink() {
  return (
    <Link href="/employer/offer-templates" className="hover:underline">
      Offer templates
    </Link>
  )
}

/** A post that cannot be sent twice by a second click while the first is on its way. */
export function postOnce(
  url: string,
  data: Record<string, string>,
  setBusy: (busy: boolean) => void
) {
  router.post(url, data, {
    preserveScroll: true,
    onStart: () => setBusy(true),
    onFinish: () => setBusy(false),
  })
}
