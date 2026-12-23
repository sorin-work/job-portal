import { useState } from 'react'
import { Alert, Button, Field, TextInput } from '~/components/ui'
import { PostFailed } from '~/lib/post_json'
import {
  CHOSEN_EVENTS,
  CHOSEN_EVENT_KEYS,
  type ChosenEvent,
  type WebhookOff,
} from '@domain/public_api'

/** For the pages about the API and the webhooks of a company. */

/** What to say when a request outside Inertia did not work out. */
export function problemOf(error: unknown): string {
  if (!(error instanceof PostFailed)) return 'The site did not answer. Try again.'
  if (error.status === 422 || error.status === 403) return error.message
  return error.shown ?? 'That did not work. Reload the page and try again.'
}

/** A token or a secret right after it was made: there is no second look. */
export function ShownOnce(props: { label: string; value: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <Alert kind="info">
      <div className="space-y-3">
        <Field
          label={props.label}
          name="shownOnce"
          hint="Copy it now and keep it in a safe place, not in an email. It is not shown again."
        >
          <TextInput
            name="shownOnce"
            readOnly
            autoFocus
            spellCheck={false}
            className="font-mono"
            value={props.value}
            onFocus={(event) => event.target.select()}
          />
        </Field>
        <div className="flex items-center gap-4">
          <Button
            type="button"
            onClick={() =>
              navigator.clipboard
                ?.writeText(props.value)
                .then(() => setCopied(true))
                // Not allowed here: the text is selected, so it can be copied by hand.
                .catch(() => {})
            }
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button type="button" variant="link" onClick={props.onDone}>
            I have it
          </Button>
        </div>
      </div>
    </Alert>
  )
}

/** Which events an address hears of. The last one is no choice, so it says why. */
export function EventChoices(props: {
  value: ChosenEvent[]
  onChange: (value: ChosenEvent[]) => void
}) {
  return (
    <fieldset className="space-y-2 text-sm">
      <legend className="mb-1 font-medium text-slate-700">Tell it when</legend>
      {CHOSEN_EVENT_KEYS.map((event) => (
        <label key={event} className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={props.value.includes(event)}
            onChange={(e) =>
              props.onChange(
                e.target.checked
                  ? [...props.value, event]
                  : props.value.filter((other) => other !== event)
              )
            }
          />
          <EventName label={CHOSEN_EVENTS[event]} name={event} />
        </label>
      ))}
      <label className="flex items-start gap-2 text-slate-600">
        <input type="checkbox" className="mt-1" checked disabled readOnly />
        <EventName
          label="A candidate deleted their account. Always sent, so that your copy can go as well"
          name="application.erased"
        />
      </label>
    </fieldset>
  )
}

function EventName(props: { label: string; name: string }) {
  return (
    <span>
      {props.label} <code className="text-xs text-slate-500">{props.name}</code>
    </span>
  )
}

/** Whether it works, in a word. */
export function WebhookState(props: { off: WebhookOff | null; failingSince: string | null }) {
  const { off, failingSince } = props
  const [text, style] = off
    ? [
        off === 'owner'
          ? 'Off'
          : off === 'gone'
            ? 'Switched off because the address is gone'
            : 'Switched off because it kept failing',
        off === 'owner' ? 'bg-slate-100 text-slate-700' : 'bg-red-100 text-red-800',
      ]
    : failingSince
      ? [`Failing since ${new Date(failingSince).toLocaleString()}`, 'bg-amber-100 text-amber-900']
      : ['On', 'bg-green-100 text-green-800']
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${style}`}>
      {text}
    </span>
  )
}
