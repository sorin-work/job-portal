import { useState, type FormEvent, type ReactNode } from 'react'
import { Alert, Button, Field, TextInput } from '~/components/ui'
import { problemOf } from '~/components/integrations'
import { postJson } from '~/lib/post_json'
import {
  CHAT_ADDRESS_MAX,
  CHAT_EVENTS,
  CHAT_EVENT_KEYS,
  CHAT_SERVICES,
  type ChatEvent,
  type ChatService,
} from '@domain/chat'
import type { WebhookOff } from '@domain/public_api'

/** For the pages about channels in Slack and Microsoft Teams. */

export type Chat = {
  id: number
  service: ChatService
  address: string | null
  job: { id: number; title: string } | null
  events: ChatEvent[]
  off: WebhookOff | null
  offAt: string | null
  failingSince: string | null
}

export const titleOf = ({ service, job }: Chat) =>
  `${CHAT_SERVICES[service]}, ${job ? job.title : 'all adverts'}`

export const UNREADABLE = 'The address cannot be read any more. Enter it again.'

/**
 * Address and events. Sent outside of Inertia, which keeps fields in the
 * session when something is wrong with them, and the address is a secret.
 */
export function ChatForm(props: {
  to: string
  /** Null for a new one, which needs an address. */
  events: ChatEvent[] | null
  label: string
  more?: { fields: ReactNode; values: object }
  onDone: (id: number) => void
  onCancel?: () => void
}) {
  const isNew = props.events === null
  const [url, setUrl] = useState('')
  const [events, setEvents] = useState<ChatEvent[]>(props.events ?? CHAT_EVENT_KEYS)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!events.length) return setProblem('Choose at least one kind of news.')
    setBusy(true)
    setProblem(null)
    try {
      const { id } = await postJson<{ id: number }>(props.to, {
        url: url || undefined,
        events,
        ...props.more?.values,
      })
      setUrl('')
      props.onDone(id)
    } catch (error) {
      setProblem(problemOf(error))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {props.more?.fields}
      <Field
        label={isNew ? 'Address of the channel' : 'New address (optional)'}
        name="chatUrl"
        hint={
          isNew
            ? 'From Slack or Teams. We store it encrypted and do not show it again.'
            : 'Leave it empty to keep the one there is.'
        }
      >
        <TextInput
          name="chatUrl"
          required={isNew}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          maxLength={CHAT_ADDRESS_MAX}
          placeholder="https://"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </Field>
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1 font-medium text-slate-700">Post when</legend>
        {CHAT_EVENT_KEYS.map((key) => (
          <label key={key} className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={events.includes(key)}
              onChange={(event) =>
                setEvents(
                  event.target.checked ? [...events, key] : events.filter((other) => other !== key)
                )
              }
            />
            {CHAT_EVENTS[key]}
          </label>
        ))}
      </fieldset>
      {problem ? <Alert kind="error">{problem}</Alert> : null}
      <div className="flex gap-3">
        <Button disabled={busy}>{props.label}</Button>
        {props.onCancel ? (
          <Button type="button" variant="secondary" onClick={props.onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  )
}

/** On the page where people choose their own notifications. */
export function ChatLink({ mayConnect }: { mayConnect: boolean }) {
  return (
    <p className="mt-6 text-sm text-slate-700">
      New applications and finished interviews can also be posted in a channel of your team.{' '}
      {mayConnect ? (
        <a href="/employer/chat" className="text-brand-700 underline">
          Connect Slack or Microsoft Teams
        </a>
      ) : (
        'The owners of the company connect Slack or Microsoft Teams.'
      )}
    </p>
  )
}
