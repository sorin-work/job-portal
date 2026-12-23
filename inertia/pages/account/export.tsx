import { Link, useForm, usePoll } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextInput } from '~/components/ui'
import {
  ABOUT_WHAT_WAS_WRITTEN,
  EXPORT_FILES,
  EXPORT_FILES_MAX,
  EXPORT_FILE_KEYS,
  EXPORT_KEEP_DAYS,
  NOT_IN_ARCHIVE,
  sizeText,
  type ExportState,
} from '@domain/data_export'

type Props = {
  state: ExportState
  askedAt: string | null
  size: number | null
  until: string | null
  nextAt: string | null
}

const time = (value: string) => new Date(value).toLocaleString()

/** Asking and downloading take the password again, each on its own. */
function WithPassword(props: { action: string; button: string; hint: string }) {
  const form = useForm({ password: '' })
  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(props.action, { preserveScroll: true, onFinish: () => form.reset() })
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Your password" name="password" error={form.errors.password} hint={props.hint}>
        <TextInput
          name="password"
          type="password"
          autoComplete="current-password"
          value={form.data.password}
          onChange={(event) => form.setData('password', event.target.value)}
          required
        />
      </Field>
      <Button disabled={form.processing}>{props.button}</Button>
    </form>
  )
}

const WHY_PASSWORD = 'So that nobody gets all of this from a computer you left signed in.'

function Waiting({ askedAt }: { askedAt: string }) {
  usePoll(3000)
  return (
    <div role="status" className="flex items-start gap-4">
      <span
        aria-hidden="true"
        className="mt-0.5 h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-brand-100 border-t-brand-600"
      />
      <div className="space-y-1 text-sm text-slate-700">
        <p className="font-medium text-slate-900">We are putting your data together…</p>
        <p>
          You asked for it on {time(askedAt)}. It mostly takes a minute, longer with videos. You can
          leave this page: you get an email when it is ready.
        </p>
      </div>
    </div>
  )
}

function Ready({ size, until, nextAt }: { size: number; until: string; nextAt: string | null }) {
  const canAskAgain = !nextAt || new Date(nextAt) <= new Date()
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-700">
        Your data is ready: one ZIP file with {sizeText(size)}. We delete it on {time(until)}. Keep
        it in a safe place, because whoever has the file can read all of it.
      </p>
      <WithPassword action="/account/export/download" button="Download" hint={WHY_PASSWORD} />
      {canAskAgain ? (
        <details className="border-t border-slate-200 pt-4 text-sm">
          <summary className="cursor-pointer text-brand-700">Make a new one</summary>
          <div className="mt-3 space-y-3">
            <p className="text-slate-700">It takes the place of the one above.</p>
            <WithPassword
              action="/account/export"
              button="Put my data together again"
              hint={WHY_PASSWORD}
            />
          </div>
        </details>
      ) : (
        <p className="border-t border-slate-200 pt-4 text-sm text-slate-600">
          You can ask for a new one from {time(nextAt)}.
        </p>
      )}
    </div>
  )
}

function Ask() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-700">
        We put everything into one ZIP file. You get an email when it is ready, and then have{' '}
        {EXPORT_KEEP_DAYS} days to download it here. You can do this once an hour.
      </p>
      <WithPassword action="/account/export" button="Put my data together" hint={WHY_PASSWORD} />
    </div>
  )
}

export default function DataExportPage({ state, askedAt, size, until, nextAt }: Props) {
  return (
    <AppLayout title="Your data">
      <p className="mb-2 text-sm">
        <Link href="/account" className="text-brand-700 hover:underline">
          Back to your account
        </Link>
      </p>
      <h1 className="mb-6 text-2xl font-semibold">Download your data</h1>
      <Card className="mb-6 space-y-4">
        {state === 'failed' ? (
          <Alert kind="error">
            Something went wrong while we put your data together. You can ask for it again now.
          </Alert>
        ) : null}
        {state === 'waiting' ? (
          <Waiting askedAt={askedAt!} />
        ) : state === 'ready' ? (
          <Ready size={size!} until={until!} nextAt={nextAt} />
        ) : (
          <Ask />
        )}
      </Card>

      <Card className="mb-6">
        <h2 className="mb-3 text-lg font-semibold">What is in it</h2>
        <dl className="space-y-3 text-sm">
          {EXPORT_FILE_KEYS.map((file) => (
            <div key={file}>
              <dt className="font-medium">{EXPORT_FILES[file].title}</dt>
              <dd className="text-slate-600">{EXPORT_FILES[file].about}</dd>
            </div>
          ))}
          <div>
            <dt className="font-medium">Files</dt>
            <dd className="text-slate-600">
              Your CVs and the recordings and videos that are still stored, up to{' '}
              {sizeText(EXPORT_FILES_MAX)} together. For what is above that there is a link instead.
            </dd>
          </div>
        </dl>
        <p className="mt-4 text-sm text-slate-700">
          The data is in JSON files, which other programs can read, and a page called README.html
          says what is where.
        </p>
      </Card>

      <Card className="mb-6">
        <h2 className="mb-3 text-lg font-semibold">What companies wrote</h2>
        <p className="text-sm text-slate-700">{ABOUT_WHAT_WAS_WRITTEN}</p>
      </Card>

      <Card>
        <h2 className="mb-3 text-lg font-semibold">What is not in it, and why</h2>
        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
          {NOT_IN_ARCHIVE.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </Card>
    </AppLayout>
  )
}
