import { Link } from '@inertiajs/react'
import { AgreementDocument, type AgreementData } from '~/components/agreement'
import AppLayout from '~/layouts/app_layout'
import { Button } from '~/components/ui'

type Props = {
  back: string
  document: AgreementData
  agreement: { id: number; signedName: string; signedAt: string; hash: string }
}

/** A signed text on paper, or as a PDF from the browser's print dialog. */
export default function PrintedAgreement({ back, document, agreement }: Props) {
  const url = `${back}${back.endsWith('/agreements') ? '' : '/agreements'}/${agreement.id}/record`
  return (
    <AppLayout title={`${document.title}: ${document.person}, ${document.company}`}>
      <div className="mb-6 flex flex-wrap items-center gap-4 print:hidden">
        <Button type="button" onClick={() => window.print()}>
          Print
        </Button>
        <a href={url} className="text-sm text-brand-700 underline">
          Download the record
        </a>
        <Link href={back} className="text-sm text-brand-700 underline">
          Back
        </Link>
      </div>
      <div className="rounded-lg border border-slate-200 bg-white p-8 print:border-0 print:p-0">
        <h1 className="mb-4 text-2xl font-semibold break-words">{document.title}</h1>
        <AgreementDocument document={document} />
        <section className="mt-6 border-t border-slate-200 pt-4 text-sm break-words">
          <h2 className="mb-2 font-semibold">Signature</h2>
          <p>
            {document.person} agreed to this text on{' '}
            {new Date(agreement.signedAt).toLocaleString('en-GB', {
              dateStyle: 'long',
              timeStyle: 'medium',
              timeZone: 'UTC',
            })}{' '}
            UTC and signed with the name <strong>{agreement.signedName}</strong>.
          </p>
          <p className="mt-1 text-slate-600">“{document.statement}”</p>
          <p className="mt-2 text-xs text-slate-500">
            Accepted on this site: signed in to the account with a confirmed email address, ticked
            the sentence above and typed the name. This is a simple electronic acceptance, not a
            qualified electronic signature.
          </p>
          <p className="mt-2 text-xs break-all text-slate-500">
            SHA-256 of the record: <code>{agreement.hash}</code>
          </p>
        </section>
      </div>
    </AppLayout>
  )
}
