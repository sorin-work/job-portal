import { Link, router, useForm } from '@inertiajs/react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextInput } from '~/components/ui'
import {
  Confirm,
  InvoiceNotes,
  InvoicePaper,
  PrintButton,
  type InvoiceDetail,
} from '~/components/invoice'
import { formatMoney } from '@domain/hourly_pay'

type Props = {
  invoice: InvoiceDetail
  /** An owner, and not the contractor of this invoice. */
  canManage: boolean
  reasonMax: number
  /** Null when it cannot be paid through the site. */
  online: { provider: string; ready: boolean } | null
}

export default function EmployerInvoice({ invoice, canManage, reasonMax, online }: Props) {
  const url = `/employer/work/invoices/${invoice.id}`
  const open = invoice.status === 'open' && !invoice.creditsLabel
  const settles = canManage && open && !invoice.held && !invoice.paymentUnderWay
  return (
    <AppLayout title={invoice.label}>
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link href="/employer/work/invoices" className="text-sm text-brand-700 hover:underline">
          All invoices
        </Link>
        <PrintButton />
      </div>
      <InvoiceNotes invoice={invoice} side="company" />
      <InvoicePaper invoice={invoice} side="company" />

      <div className="mt-6 space-y-6 print:hidden">
        {settles ? (
          <>
            <Card className="space-y-4">
              <h2 className="text-lg font-semibold">Pay</h2>
              {online?.ready ? <PayButton invoice={invoice} url={url} online={online} /> : null}
              {online && !online.ready ? (
                <Alert kind="info">
                  It cannot be paid through this site yet, because the identity or the payout
                  account of the contractor is not confirmed. They see on their own page what is
                  missing.
                </Alert>
              ) : null}
              <div className="space-y-2">
                <p className="text-sm text-slate-600">
                  Have you paid the contractor yourself, for example by bank transfer? Then say so
                  here. This site does not check it, and the contractor gets an email.
                  {invoice.fee ? ' The fee is settled with the people who run this site.' : ''}
                </p>
                <Confirm
                  label="Mark as paid outside this site"
                  question="Is it really paid?"
                  onYes={() => router.post(`${url}/outside`)}
                />
              </div>
            </Card>
            <CreditForm url={url} reasonMax={reasonMax} />
          </>
        ) : null}
        {open && !canManage ? (
          <p className="text-sm text-slate-600">
            Owners of the company pay invoices and take them back.
          </p>
        ) : null}
        {canManage && invoice.paidHow === 'outside' ? (
          <Confirm
            label="It is not paid after all"
            question="Open the invoice again?"
            onYes={() => router.delete(`${url}/outside`)}
          />
        ) : null}
      </div>
    </AppLayout>
  )
}

function PayButton(props: {
  invoice: InvoiceDetail
  url: string
  online: { provider: string; ready: boolean }
}) {
  const { post, processing } = useForm({})
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        post(`${props.url}/pay`)
      }}
    >
      <Button disabled={processing}>
        Pay {formatMoney(props.invoice.total, props.invoice.currency)}
      </Button>
      <p className="mt-2 text-xs text-slate-500">
        You go to the site of {props.online.provider}. Card and bank details stay there. When the
        money has arrived, the contractor gets their share.
      </p>
    </form>
  )
}

function CreditForm({ url, reasonMax }: { url: string; reasonMax: number }) {
  const { data, setData, post, processing, errors } = useForm({ reason: '' })
  return (
    <Card>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          post(`${url}/credit`)
        }}
      >
        <h2 className="text-lg font-semibold">Something is wrong?</h2>
        <p className="text-sm text-slate-600">
          An invoice is not changed. A credit note takes all of it back, and then the weeks can go
          on a new one. Wrong hours are put right on the page of the week first.
        </p>
        <Field label="Why" name="reason" error={errors.reason} hint="Printed on the credit note.">
          <TextInput
            name="reason"
            maxLength={reasonMax}
            value={data.reason}
            onChange={(event) => setData('reason', event.target.value)}
          />
        </Field>
        <Button variant="secondary" disabled={processing}>
          Take back with a credit note
        </Button>
      </form>
    </Card>
  )
}
