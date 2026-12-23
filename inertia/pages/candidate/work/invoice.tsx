import { Link } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Alert } from '~/components/ui'
import {
  InvoiceNotes,
  InvoicePaper,
  PrintButton,
  type InvoiceDetail,
} from '~/components/invoice'
import { formatMoney } from '@domain/hourly_pay'

export default function ContractorInvoice({ invoice }: { invoice: InvoiceDetail }) {
  return (
    <AppLayout title={invoice.label}>
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link href="/work/invoices" className="text-sm text-brand-700 hover:underline">
          All invoices
        </Link>
        <PrintButton />
      </div>
      <InvoiceNotes invoice={invoice} side="contractor" />
      {invoice.payout && !invoice.held ? (
        <div className="mb-4 print:hidden">
          <Alert kind="info">
            Your share, {formatMoney(invoice.subtotal, invoice.currency)}: {invoice.payout}.
          </Alert>
        </div>
      ) : null}
      <InvoicePaper invoice={invoice} side="contractor" />
    </AppLayout>
  )
}
