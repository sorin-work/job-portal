import { Link } from '@inertiajs/react'
import {
  OfferDocument,
  OfferSignature,
  type OfferDocumentData,
  type OfferHistory,
} from '~/components/offer'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button } from '~/components/ui'

type Props = {
  back: string
  document: OfferDocumentData
  offer: OfferHistory & { id: number; state: string }
  provider: string | null
}

/** An accepted offer on paper, or as a PDF from the browser's print dialog. */
export default function PrintedOffer({ back, document, offer, provider }: Props) {
  return (
    <AppLayout title={`Offer ${offer.id}: ${document.role}, ${document.company}`}>
      <div className="mb-6 flex items-center gap-4 print:hidden">
        <Button type="button" onClick={() => window.print()}>
          Print
        </Button>
        <Link href={back} className="text-sm text-brand-700 underline">
          Back to the offer
        </Link>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-8 print:border-0 print:p-0">
        <h1 className="mb-4 text-2xl font-semibold">{document.role}</h1>
        {offer.state === 'called_off' ? (
          <div className="mb-4">
            <Alert kind="info">
              The company noted on {new Date(offer.endedAt!).toLocaleDateString()} that this offer
              does not hold any more.
            </Alert>
          </div>
        ) : null}
        <OfferDocument document={document} />
        <OfferSignature offer={offer} document={document} provider={provider} />
      </div>
    </AppLayout>
  )
}
