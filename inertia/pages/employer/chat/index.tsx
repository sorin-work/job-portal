import { Link, router } from '@inertiajs/react'
import { useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import { ChatForm, UNREADABLE, titleOf, type Chat } from '~/components/chat'
import { WebhookState } from '~/components/integrations'
import { Alert, Button, Card, Field, Select } from '~/components/ui'
import { CHAT_EVENTS } from '@domain/chat'

type Props = {
  chats: Chat[]
  /** Adverts without a channel of their own. */
  jobs: Array<{ id: number; title: string }>
  canAdd: boolean
}

function NewChat({ chats, jobs, onCancel }: Props & { onCancel: () => void }) {
  const hasGeneral = chats.some(({ job }) => job === null)
  const [jobId, setJobId] = useState(hasGeneral ? String(jobs[0]?.id ?? '') : '')
  return (
    <div className="border-t border-slate-100 pt-4">
      <ChatForm
        to="/employer/chat"
        events={null}
        label="Connect the channel"
        onCancel={onCancel}
        onDone={(id) => router.visit(`/employer/chat/${id}`)}
        more={{
          values: { jobId: jobId ? Number(jobId) : undefined },
          fields: (
            <Field label="For" name="chatJob">
              <Select
                name="chatJob"
                value={jobId}
                onChange={(event) => setJobId(event.target.value)}
              >
                {hasGeneral ? null : <option value="">All adverts</option>}
                {jobs.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.title} (#{job.id})
                  </option>
                ))}
              </Select>
            </Field>
          ),
        }}
      />
    </div>
  )
}

function Channels(props: Props) {
  const { chats, jobs, canAdd } = props
  const [adding, setAdding] = useState(false)
  const nothingLeft = jobs.length === 0 && chats.some(({ job }) => job === null)
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Channels</h2>
      {chats.length ? (
        <ul className="divide-y divide-slate-100 text-sm">
          {chats.map((chat) => (
            <li key={chat.id} className="space-y-1 py-3">
              <Link
                href={`/employer/chat/${chat.id}`}
                className="font-medium break-words text-brand-700 hover:underline"
              >
                {titleOf(chat)}
              </Link>
              <span className="block break-all text-slate-600">{chat.address ?? UNREADABLE}</span>
              <span className="block text-slate-600">
                {chat.events.map((event) => CHAT_EVENTS[event]).join(', ')}
              </span>
              <WebhookState off={chat.off} failingSince={chat.failingSince} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-600">There are none yet.</p>
      )}
      {adding ? (
        <NewChat {...props} onCancel={() => setAdding(false)} />
      ) : canAdd && !nothingLeft ? (
        <Button type="button" variant="secondary" onClick={() => setAdding(true)}>
          Connect a channel
        </Button>
      ) : null}
    </Card>
  )
}

function HowTo() {
  return (
    <Card className="space-y-4 text-sm text-slate-700">
      <h2 className="text-lg font-semibold text-slate-900">Where the address comes from</h2>
      <div>
        <h3 className="font-medium">Slack</h3>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Make an app for your workspace at api.slack.com/apps, or open one you have.</li>
          <li>Switch on “Incoming Webhooks” in it and add a webhook to the channel.</li>
          <li>Copy the address. It begins with https://hooks.slack.com/services/.</li>
        </ol>
      </div>
      <div>
        <h3 className="font-medium">Microsoft Teams</h3>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Open the menu “…” of the channel and choose “Workflows”.</li>
          <li>Take the template that sends webhook alerts to a channel, and save it.</li>
          <li>
            Copy the address. “Anyone” has to be allowed to trigger the workflow: the address is the
            key.
          </li>
        </ol>
        <p className="mt-1">
          The workflow belongs to whoever made it. Add a second owner to it in Teams, or it may stop
          when that person leaves.
        </p>
      </div>
    </Card>
  )
}

export default function Chats(props: Props) {
  return (
    <AppLayout title="Slack and Teams">
      <Link href="/employer/company" className="text-sm text-brand-700 hover:underline">
        Company
      </Link>
      <h1 className="text-2xl font-semibold">Slack and Teams</h1>
      <div className="mt-1 mb-6 max-w-3xl space-y-2 text-sm text-slate-600">
        <p>
          We post in a channel of yours when somebody applies or finishes a written interview: the
          name, the advert, the stage and a link. What comes in within a minute goes into one
          message. An advert with a channel of its own is only posted there. Only owners see this
          page.
        </p>
        <p>
          Everybody in the channel reads the names, so choose one that only your hiring team is in.
          When a candidate deletes their account, we post nothing more about them, but you have to
          delete the messages that are there.
        </p>
      </div>
      {props.canAdd ? null : (
        <div className="mb-6">
          <Alert kind="info">
            Connecting a channel needs a confirmed email address and a company that is not
            suspended.
          </Alert>
        </div>
      )}
      <div className="grid items-start gap-6 md:grid-cols-2">
        <Channels {...props} />
        <HowTo />
      </div>
    </AppLayout>
  )
}
