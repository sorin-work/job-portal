import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { AgreementDocument, type AgreementData } from '~/components/agreement'
import { StepBadge, type SignedLine, type StepLine } from '~/components/project_start'
import { Alert, Button, Card, Field, TextInput } from '~/components/ui'
import {
  DOCUMENT_KEEP_DAYS,
  STEP_LIMITS,
  isWithPerson,
  type DocumentStatus,
  type StepState,
} from '@domain/project_start'

type Props = {
  place: { id: number; title: string; company: string; endsOn: string | null }
  step: StepLine & {
    state: StepState
    revision: number
    note: string | null
    html: string | null
  }
  onHold: string | null
  agreement: (AgreementData & { hash: string }) | null
  signed: SignedLine | null
  document: {
    id: number
    status: DocumentStatus
    name: string
    about: string
    at: string
    reason: string | null
    file: boolean
  } | null
  emailConfirmed: boolean
}

const day = (value: string) => new Date(value).toLocaleDateString()

function ReadText({ place, step, onHold }: Props) {
  const form = useForm({ revision: step.revision })
  return (
    <Card>
      <div
        className="prose-job space-y-3 break-words text-slate-800"
        dangerouslySetInnerHTML={{ __html: step.html! }}
      />
      {isWithPerson(step.state) && !onHold ? (
        <form
          className="mt-6 border-t border-slate-200 pt-4"
          onSubmit={(event) => {
            event.preventDefault()
            // The text may have changed while the page was open.
            form.transform(() => ({ revision: step.revision }))
            form.post(`/project-places/${place.id}/steps/${step.id}/read`)
          }}
        >
          <Button disabled={form.processing}>I have read this</Button>
          <p className="mt-2 text-xs text-slate-500">
            {place.company} sees that you say so. It is no signature.
          </p>
        </form>
      ) : null}
    </Card>
  )
}

function SignText({ place, step, agreement, onHold, signed, emailConfirmed }: Props) {
  const form = useForm({ agree: false, name: '', hash: '' })
  const open = isWithPerson(step.state)

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({ ...data, hash: agreement!.hash }))
    form.post(`/project-places/${place.id}/steps/${step.id}/sign`)
  }

  if (!open) {
    return signed ? (
      <Card>
        <p className="mb-2 text-sm">
          You signed this on {day(signed.signedAt)}. The text as you signed it is kept as it was.
        </p>
        <Link
          href={`/project-places/${place.id}/agreements/${signed.id}`}
          className="text-sm font-medium text-brand-700 underline"
        >
          See and print it
        </Link>
      </Card>
    ) : null
  }
  return (
    <>
      {signed ? (
        <Alert kind="info">
          You signed an earlier version on {day(signed.signedAt)}, which is{' '}
          <Link href={`/project-places/${place.id}/agreements/${signed.id}`} className="underline">
            kept as it was
          </Link>
          . {place.company} asks you to sign the new text as well.
        </Alert>
      ) : null}
      <Card>
        <AgreementDocument document={agreement!} />
        {onHold ? null : (
          <div className="mt-6 border-t border-slate-200 pt-4">
            {emailConfirmed ? (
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
                    <span>{agreement!.statement}</span>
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
                    maxLength={STEP_LIMITS.name}
                    value={form.data.name}
                    onChange={(event) => form.setData('name', event.target.value)}
                    required
                  />
                </Field>
                <Button disabled={form.processing || !form.data.agree || !form.data.name.trim()}>
                  Sign
                </Button>
                <p className="text-xs text-slate-500">
                  We keep exactly this text, the time and the name you type, and {place.company}{' '}
                  keeps it when you leave the project or delete your account. That is a simple
                  electronic acceptance and not a qualified electronic signature. Some contracts
                  need one, or paper; ask the company if you are not sure. We do not check whether a
                  text is fair or legal.
                </p>
              </form>
            ) : (
              <p className="text-sm">
                Please confirm your email address first. The link is in the email you got when you
                signed up.
              </p>
            )}
          </div>
        )}
      </Card>
    </>
  )
}

function HandIn({ place, step, document, onHold }: Props) {
  const form = useForm<{ document: File | null }>({ document: null })
  const [busy, setBusy] = useState(false)
  const url = `/project-places/${place.id}/steps/${step.id}/document`
  const waits = document?.status === 'waiting'
  const settled = step.state === 'done' || step.state === 'waived'

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(url, { forceFormData: true, onSuccess: () => form.reset() })
  }

  return (
    <>
      {document?.status === 'refused' ? (
        <Alert kind="error">
          <p>
            {place.company} has not accepted {document.name}. The file is deleted.
          </p>
          <p className="mt-1 break-words">The reason they gave: {document.reason}</p>
        </Alert>
      ) : null}
      <Card>
        {step.note ? (
          <p className="mb-4 text-sm break-words whitespace-pre-line">{step.note}</p>
        ) : null}
        {document && document.status !== 'refused' ? (
          <div className="mb-4 text-sm">
            <p className="break-words">
              {document.file ? (
                <a
                  href={`/project-places/${place.id}/documents/${document.id}`}
                  className="text-brand-700 underline"
                >
                  {document.name}
                </a>
              ) : (
                document.name
              )}{' '}
              <span className="text-slate-600">
                ({document.about}), handed in on {day(document.at)}
                {document.file ? '' : '. The file is deleted'}
              </span>
            </p>
            {waits && !onHold ? (
              <Button
                type="button"
                variant="link"
                className="mt-1"
                disabled={busy}
                onClick={() => {
                  if (!confirm('Take your document back? The file is deleted.')) return
                  router.delete(url, {
                    preserveScroll: true,
                    onStart: () => setBusy(true),
                    onFinish: () => setBusy(false),
                  })
                }}
              >
                Take it back
              </Button>
            ) : null}
          </div>
        ) : null}
        {settled || onHold ? null : (
          <form onSubmit={submit} className="space-y-4">
            <Field
              label={waits ? 'Another file instead' : 'File'}
              name="document"
              error={form.errors.document}
              hint="PDF, JPEG or PNG, up to 10 MB."
            >
              <input
                // Emptied together with the form.
                key={document?.id ?? 0}
                id="document"
                name="document"
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                className="block w-full text-sm"
                aria-describedby={form.errors.document ? 'document-error' : undefined}
                onChange={(event) => form.setData('document', event.target.files?.[0] ?? null)}
                required
              />
            </Field>
            <Button disabled={form.processing || !form.data.document}>
              {form.processing ? 'Sending' : 'Hand in'}
            </Button>
          </form>
        )}
        <div className="mt-4 space-y-1 text-xs text-slate-500">
          <p>
            Only the people at {place.company} who work on this project can open the file. It is
            deleted at once when they do not accept it, when you leave the project and when you
            delete your account; {DOCUMENT_KEEP_DAYS} days after they accepted it; and when the
            project is over{place.endsOn ? ` on ${place.endsOn}` : ''}. A copy they made is not in
            our hands.
          </p>
          <p>
            You do not have to show a passport or an identity card here. If you are asked for one,
            ask the company for the identity check instead.
          </p>
        </div>
      </Card>
    </>
  )
}

/** One thing to do before the start: a text to read or sign, or a document. */
export default function StartStep(props: Props) {
  const { place, step, onHold } = props
  return (
    <AppLayout title={`${step.title}: ${place.title}`}>
      <Link
        href={`/project-places/${place.id}`}
        className="text-sm break-words text-brand-700 hover:underline"
      >
        {place.title}
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold break-words">{step.title}</h1>
        <StepBadge state={step.state} mine />
      </div>
      <div className="space-y-6">
        {onHold ? <Alert kind="info">{onHold}</Alert> : null}
        {step.kind === 'read' ? (
          <ReadText {...props} />
        ) : step.kind === 'sign' ? (
          <SignText {...props} />
        ) : (
          <HandIn {...props} />
        )}
      </div>
    </AppLayout>
  )
}
