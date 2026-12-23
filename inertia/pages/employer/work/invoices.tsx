import AppLayout from '~/layouts/app_layout'
import { Card } from '~/components/ui'
import WorkTabs from '~/components/work_nav'
import {
  BillingDetails,
  DraftList,
  InvoiceList,
  type DraftRow,
  type InvoiceRow,
} from '~/components/invoice'

type Props = {
  drafts: DraftRow[]
  invoices: InvoiceRow[]
  meta: { currentPage: number; lastPage: number }
  details: string
  canManage: boolean
}

export default function EmployerInvoices(props: Props) {
  return (
    <AppLayout title="Invoices" wide>
      <h1 className="mb-2 text-2xl font-semibold">Work</h1>
      <p className="mb-6 text-sm text-slate-600">
        Invoices are made from the weeks you approved. You or the contractor can make one. Once it
        is there it is not changed any more; if something is wrong, an owner takes it back with a
        credit note.
      </p>
      <WorkTabs side="company" />
      <h2 className="mb-3 text-lg font-semibold">Approved and on no invoice yet</h2>
      <Card className="mb-8 py-3">
        <DraftList drafts={props.drafts} side="company" />
      </Card>
      <h2 className="mb-3 text-lg font-semibold">Invoices</h2>
      <Card className="mb-8 py-3">
        <InvoiceList invoices={props.invoices} meta={props.meta} side="company" />
      </Card>
      <h2 className="mb-3 text-lg font-semibold">Your details on invoices</h2>
      <Card>
        <BillingDetails details={props.details} side="company" readOnly={!props.canManage} />
      </Card>
    </AppLayout>
  )
}
