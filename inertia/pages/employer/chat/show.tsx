import { Link, router, usePoll } from '@inertiajs/react'
import { useEffect } from 'react'
import AppLayout from '~/layouts/app_layout'
import { ChatForm, UNREADABLE, titleOf, type Chat } from '~/components/chat'
import { WebhookState } from '~/components/integrations'
import { Alert, Button, Card } from '~/components/ui'
import { CHAT_EVENTS, CHAT_SERVICES, type ChatEvent } from '@domain/chat'
import {
  DELIVERIES_KEPT_DAYS,
  WEBHOOK_OFF_AFTER_DAYS,
  type DeliveryState,
} from '@domain/public_api'

type Delivery = {
  id: number
  event: ChatEvent | 'webhook.test'
  applicationId: number | null
  state: DeliveryState
  attempts: number
  status: number | null
  error: string | null
  createdAt: string
}

type Props = { chat: Chat; deliveries: Delivery[]; canChange: boolean }

const STATES: Record<DeliveryState, { label: string; style: string }> = {
  waiting: { label: 'Waiting', style: 'text-slate-700' },
  delivered: { label: 'Posted', style: 'text-green-800' },
  failed: { label: 'Not posted', style: 'text-red-700' },
}

function how({ state, attempts, status, error }: Delivery) {
  const parts = [
    error,
    error && status ? `HTTP ${status}` : null,
    state === 'waiting' && attempts ? 'will be tried again' : null,
  ]
  return parts.filter(Boolean).join(', ')
}

function Log({ deliveries }: Pick<Props, 'deliveries'>) {
  return (
    <Card>
      {deliveries.length ? (
        <ul className="divide-y divide-slate-100 text-sm">
          {deliveries.map((delivery) => (
            <li key={delivery.id} className="flex flex-wrap justify-between gap-x-4 py-2">
              <span className="min-w-0">
                {delivery.event === 'webhook.test' ? 'Test' : CHAT_EVENTS[delivery.event]}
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
                <span className="block text-slate-500">
                  {new Date(delivery.createdAt).toLocaleString()}
                </span>
              </span>
              <span>
                <span className={`font-medium ${STATES[delivery.state].style}`}>
                  {STATES[delivery.state].label}
                </span>
                <span className="block text-xs text-slate-600">{how(delivery)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-600">
          Nothing yet. A test shows whether the channel gets it.
        </p>
      )}
    </Card>
  )
}

export default function ChatPage({ chat, deliveries, canChange }: Props) {
  const service = CHAT_SERVICES[chat.service]
  const path = `/employer/chat/${chat.id}`
  const post = (what: string) => router.post(`${path}/${what}`, {}, { preserveScroll: true })

  // Something is on its first try, which takes seconds. Later ones take minutes.
  const underway = deliveries.some(
    ({ state, attempts, error }) => state === 'waiting' && attempts === 0 && !error
  )
  const poll = usePoll(2000, { only: ['deliveries', 'chat'] }, { autoStart: false })
  useEffect(() => {
    if (!underway) return
    poll.start()
    return () => poll.stop()
  }, [underway])

  return (
    <AppLayout title="Slack and Teams">
      <Link href="/employer/chat" className="text-sm text-brand-700 hover:underline">
        Slack and Teams
      </Link>
      <h1 className="text-2xl font-semibold break-words">{titleOf(chat)}</h1>
      <p className="text-sm break-all text-slate-600">{chat.address}</p>
      <div className="mt-2 mb-6 flex flex-wrap items-center gap-4">
        <WebhookState off={chat.off} failingSince={chat.failingSince} />
        {canChange && !chat.off ? (
          <Button type="button" variant="link" onClick={() => post('test')}>
            Send a test
          </Button>
        ) : null}
        {canChange && chat.off ? (
          <Button type="button" variant="link" onClick={() => post('on')}>
            Switch on
          </Button>
        ) : null}
        {chat.off ? null : (
          <Button type="button" variant="link" onClick={() => post('off')}>
            Switch off
          </Button>
        )}
        <Button
          type="button"
          variant="link"
          onClick={() => {
            const question =
              'Disconnect this channel? We forget its address and stop posting. Messages that are there stay.'
            if (confirm(question)) router.delete(path)
          }}
        >
          Disconnect
        </Button>
      </div>

      <div className="mb-6 space-y-3 empty:hidden">
        {chat.address ? null : <Alert kind="error">{UNREADABLE}</Alert>}
        {chat.off === 'gone' ? (
          <Alert kind="error">
            {service} says that this address does not work any more: it was removed, or the channel
            is gone or archived. Nothing has been posted since{' '}
            {new Date(chat.offAt!).toLocaleString()}. Enter a new address to go on.
          </Alert>
        ) : null}
        {chat.off === 'failing' ? (
          <Alert kind="error">
            {service} accepted nothing for {WEBHOOK_OFF_AFTER_DAYS} days, so nothing has been posted
            since {new Date(chat.offAt!).toLocaleString()}. Enter a new address, or switch it on
            when the old one works again.
          </Alert>
        ) : null}
        {chat.off && chat.job ? (
          <p className="text-sm text-slate-600">
            While this is off, news about this advert is not posted anywhere, also not in the
            channel for all adverts. Disconnect it if it should go there.
          </p>
        ) : null}
      </div>

      <div className="grid items-start gap-6 md:grid-cols-2">
        <section className="min-w-0">
          <h2 className="mb-2 text-lg font-semibold">What was posted</h2>
          <Log deliveries={deliveries} />
          <p className="mt-2 text-xs text-slate-500">
            The latest news, from the last {DELIVERIES_KEPT_DAYS} days at most.
            {chat.service === 'teams'
              ? ' “Posted” means that the workflow has taken it. If it is not in the channel, look at the runs of the workflow in Teams.'
              : ''}
          </p>
        </section>
        {canChange ? (
          <Card>
            <h2 className="mb-4 text-lg font-semibold">Settings</h2>
            <ChatForm
              to={path}
              events={chat.events}
              label="Save"
              onDone={() => router.visit(path, { preserveScroll: true })}
            />
          </Card>
        ) : null}
      </div>
    </AppLayout>
  )
}
