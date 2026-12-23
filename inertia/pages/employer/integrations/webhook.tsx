import { Link, router, useForm, usePoll } from '@inertiajs/react'
import { useEffect, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { EventChoices, ShownOnce, WebhookState, problemOf } from '~/components/integrations'
import Pagination from '~/components/pagination'
import { Alert, Button, Card, Field, TextInput } from '~/components/ui'
import { postJson } from '~/lib/post_json'
import {
  EVENT_LABELS,
  WEBHOOK_OFF_AFTER_DAYS,
  type ChosenEvent,
  type DeliveryState,
  type WebhookEvent,
  type WebhookOff,
} from '@domain/public_api'

type Delivery = {
  id: number
  event: WebhookEvent
  eventId: string
  applicationId: number | null
  state: DeliveryState
  attempts: number
  status: number | null
  error: string | null
  durationMs: number | null
  createdAt: string
  lastAttemptAt: string | null
}

type Props = {
  webhook: {
    id: number
    url: string
    events: ChosenEvent[]
    off: WebhookOff | null
    offAt: string | null
    failingSince: string | null
  }
  deliveries: Delivery[]
  meta: { currentPage: number; lastPage: number }
  canChange: boolean
}

const STATES: Record<DeliveryState, { label: string; style: string }> = {
  waiting: { label: 'Waiting', style: 'text-slate-700' },
  delivered: { label: 'Delivered', style: 'text-green-800' },
  failed: { label: 'Failed', style: 'text-red-700' },
}

function how({ state, attempts, status, error, durationMs }: Delivery) {
  const parts = [
    status ? `HTTP ${status}` : null,
    error,
    durationMs !== null && attempts ? `${durationMs} ms` : null,
    attempts > 1 ? `${attempts} tries` : null,
    state === 'waiting' && attempts ? 'will be tried again' : null,
  ]
  return parts.filter(Boolean).join(', ')
}

function SettingsCard({ webhook }: Pick<Props, 'webhook'>) {
  const form = useForm({ url: webhook.url, events: webhook.events })
  function submit(event: FormEvent) {
    event.preventDefault()
    form.put(`/employer/api/webhooks/${webhook.id}`, { preserveScroll: true })
  }
  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">Settings</h2>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Address" name="url" error={form.errors.url}>
          <TextInput
            name="url"
            required
            inputMode="url"
            spellCheck={false}
            maxLength={500}
            value={form.data.url}
            onChange={(event) => form.setData('url', event.target.value)}
          />
        </Field>
        <EventChoices
          value={form.data.events}
          onChange={(events) => form.setData('events', events)}
        />
        <Button disabled={form.processing}>Save</Button>
      </form>
    </Card>
  )
}

function SecretCard({ webhook }: Pick<Props, 'webhook'>) {
  const [secret, setSecret] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function change() {
    const question =
      'Make a new secret? For 24 hours every message is signed with both, then only with the new one. A secret from an earlier change stops now.'
    if (!confirm(question)) return
    setBusy(true)
    setProblem(null)
    try {
      const answer = await postJson<{ secret: string }>(
        `/employer/api/webhooks/${webhook.id}/secret`,
        {}
      )
      setSecret(answer.secret)
    } catch (error) {
      setProblem(problemOf(error))
    }
    setBusy(false)
  }

  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold">Secret</h2>
      <p className="text-sm text-slate-600">
        Your program uses it to check that a message is from us. Make a new one when the old one is
        lost, or when somebody who knows it leaves.
      </p>
      {problem ? <Alert kind="error">{problem}</Alert> : null}
      {secret ? (
        <ShownOnce label="The new secret" value={secret} onDone={() => setSecret(null)} />
      ) : (
        <Button type="button" variant="secondary" disabled={busy} onClick={change}>
          New secret
        </Button>
      )}
    </Card>
  )
}

function Log({ webhook, deliveries, meta, canChange }: Props) {
  if (!deliveries.length) {
    return (
      <Card>
        <p className="text-sm text-slate-600">
          Nothing was sent yet. A test shows whether your program gets it.
        </p>
      </Card>
    )
  }
  return (
    <>
      <Card className="relative overflow-x-auto p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
            <tr>
              <th className="px-4 py-3">When</th>
              <th className="px-4 py-3">What</th>
              <th className="px-4 py-3">Result</th>
              <th className="px-4 py-3">
                <span className="sr-only">Send again</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {deliveries.map((delivery) => (
              <tr key={delivery.id} className="align-top">
                <td className="px-4 py-2 whitespace-nowrap text-slate-600">
                  {new Date(delivery.createdAt).toLocaleString()}
                </td>
                <td className="px-4 py-2">
                  {EVENT_LABELS[delivery.event]}
                  <span className="block text-xs text-slate-500">
                    {delivery.event}
                    {delivery.applicationId ? (
                      <>
                        ,{' '}
                        <Link
                          href={`/employer/applications/${delivery.applicationId}`}
                          className="text-brand-700 hover:underline"
                        >
                          application {delivery.applicationId}
                        </Link>
                      </>
                    ) : null}
                  </span>
                  <span className="block font-mono text-xs break-all text-slate-500">
                    {delivery.eventId}
                  </span>
                </td>
                <td className="px-4 py-2">
                  <span className={`font-medium ${STATES[delivery.state].style}`}>
                    {STATES[delivery.state].label}
                  </span>
                  <span className="block text-xs text-slate-600">{how(delivery)}</span>
                </td>
                <td className="px-4 py-2 whitespace-nowrap">
                  {canChange && !webhook.off ? (
                    <Button
                      type="button"
                      variant="link"
                      aria-label={`Send ${delivery.event} again`}
                      onClick={() =>
                        router.post(
                          `/employer/api/webhooks/${webhook.id}/deliveries/${delivery.id}/again`,
                          {},
                          { preserveScroll: true }
                        )
                      }
                    >
                      Send again
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Pagination
        currentPage={meta.currentPage}
        lastPage={meta.lastPage}
        href={(page) => `/employer/api/webhooks/${webhook.id}?page=${page}`}
      />
    </>
  )
}

export default function WebhookPage(props: Props) {
  const { webhook, canChange, deliveries } = props
  const path = `/employer/api/webhooks/${webhook.id}`
  const post = (what: string) => router.post(`${path}/${what}`, {}, { preserveScroll: true })

  // Something is on its first try, which takes seconds. Later ones take hours.
  const underway = deliveries.some(({ state, attempts }) => state === 'waiting' && attempts === 0)
  const poll = usePoll(2000, { only: ['deliveries', 'webhook'] }, { autoStart: false })
  useEffect(() => {
    if (!underway) return
    poll.start()
    return () => poll.stop()
  }, [underway])

  return (
    <AppLayout title="Webhook" wide>
      <Link href="/employer/api" className="text-sm text-brand-700 hover:underline">
        API and webhooks
      </Link>
      <h1 className="text-2xl font-semibold break-all">{new URL(webhook.url).host}</h1>
      <div className="mt-2 mb-6 flex flex-wrap items-center gap-4">
        <WebhookState off={webhook.off} failingSince={webhook.failingSince} />
        {canChange && !webhook.off ? (
          <Button type="button" variant="link" onClick={() => post('test')}>
            Send a test
          </Button>
        ) : null}
        {canChange && webhook.off ? (
          <Button type="button" variant="link" onClick={() => post('on')}>
            Switch on
          </Button>
        ) : null}
        {webhook.off ? null : (
          <Button type="button" variant="link" onClick={() => post('off')}>
            Switch off
          </Button>
        )}
        <Button
          type="button"
          variant="link"
          onClick={() => {
            const question =
              'Delete this webhook and its log? Your system is then not told any more when a candidate deletes their account.'
            if (confirm(question)) router.delete(path)
          }}
        >
          Delete
        </Button>
      </div>

      {webhook.off === 'failing' ? (
        <div className="mb-6">
          <Alert kind="error">
            This address accepted nothing for {WEBHOOK_OFF_AFTER_DAYS} days, so nothing is sent to
            it since {new Date(webhook.offAt!).toLocaleString()}. Switch it on when it works again,
            and fetch from the API what has changed since then. Only deletions are sent later.
          </Alert>
        </div>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <section className="min-w-0 lg:col-span-2">
          <h2 className="mb-2 text-lg font-semibold">What was sent</h2>
          <Log {...props} />
        </section>
        {canChange ? (
          <div className="min-w-0 space-y-6">
            <SettingsCard webhook={webhook} />
            <SecretCard webhook={webhook} />
          </div>
        ) : null}
      </div>
    </AppLayout>
  )
}
