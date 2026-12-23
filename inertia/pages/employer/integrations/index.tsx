import { Link, router } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { EventChoices, ShownOnce, WebhookState, problemOf } from '~/components/integrations'
import { Alert, Button, Card, Field, TextInput } from '~/components/ui'
import { postJson } from '~/lib/post_json'
import {
  API_SCOPES,
  API_SCOPE_KEYS,
  type ApiScope,
  type ChosenEvent,
  type TokenState,
  type WebhookOff,
} from '@domain/public_api'

type Token = {
  id: number
  name: string
  start: string
  scopes: ApiScope[]
  state: TokenState
  madeBy: string | null
  createdAt: string
  lastUsedAt: string | null
  expiresAt: string | null
}

type Props = {
  tokens: Token[]
  webhooks: Array<{
    id: number
    url: string
    events: ChosenEvent[]
    off: WebhookOff | null
    failingSince: string | null
  }>
  canAdd: boolean
}

const STATES: Record<Exclude<TokenState, 'active'>, string> = {
  revoked: 'Revoked',
  expired: 'Expired',
  maker_left: 'Stopped: who made it is no owner any more',
}

const day = (at: string) => new Date(at).toLocaleDateString()

/** The end is the midnight after the last day, in UTC. */
const lastDay = (at: string) =>
  new Date(new Date(at).getTime() - 1).toLocaleDateString(undefined, { timeZone: 'UTC' })

function TokenForm(props: { onMade: (token: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<ApiScope[]>([])
  const [endsOn, setEndsOn] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!scopes.length) return setProblem('Choose at least one thing it may do.')
    setBusy(true)
    setProblem(null)
    try {
      const { token } = await postJson<{ token: string }>('/employer/api/tokens', {
        name,
        scopes,
        endsOn: endsOn || undefined,
      })
      props.onMade(token)
    } catch (error) {
      setProblem(problemOf(error))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 border-t border-slate-100 pt-4">
      <Field label="Name" name="tokenName" hint="Which system uses it, such as “HR system”.">
        <TextInput
          name="tokenName"
          required
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <fieldset className="space-y-2 text-sm">
        <legend className="mb-1 font-medium text-slate-700">It may</legend>
        {API_SCOPE_KEYS.map((scope) => (
          <label key={scope} className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={scopes.includes(scope)}
              onChange={(event) =>
                setScopes(
                  event.target.checked
                    ? [...scopes, scope]
                    : scopes.filter((other) => other !== scope)
                )
              }
            />
            <span>
              {API_SCOPES[scope]} <code className="text-xs text-slate-500">{scope}</code>
            </span>
          </label>
        ))}
      </fieldset>
      <Field
        label="Last day (optional)"
        name="tokenEnd"
        hint="It works until the end of this day in UTC. Without one it works until somebody revokes it."
      >
        <TextInput
          name="tokenEnd"
          type="date"
          min={new Date().toISOString().slice(0, 10)}
          value={endsOn}
          onChange={(event) => setEndsOn(event.target.value)}
        />
      </Field>
      {problem ? <Alert kind="error">{problem}</Alert> : null}
      <div className="flex gap-3">
        <Button disabled={busy}>Make the token</Button>
        <Button type="button" variant="secondary" onClick={props.onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function TokenRow({ token }: { token: Token }) {
  const active = token.state === 'active'
  return (
    <li className="flex items-start justify-between gap-4 py-3">
      <span className="min-w-0">
        <span className={active ? 'font-medium' : 'font-medium text-slate-500'}>{token.name}</span>{' '}
        <code className="text-xs break-all text-slate-500">{token.start}…</code>
        <span className="block text-slate-600">{token.scopes.join(', ')}</span>
        <span className="block text-slate-500">
          Made {token.madeBy ? `by ${token.madeBy} ` : ''}on {day(token.createdAt)},{' '}
          {token.lastUsedAt
            ? `last used ${new Date(token.lastUsedAt).toLocaleString()}`
            : 'never used'}
          {active && token.expiresAt ? `, works until the end of ${lastDay(token.expiresAt)}` : ''}
        </span>
        {token.state === 'active' ? null : (
          <span className="block text-red-700">{STATES[token.state]}</span>
        )}
      </span>
      {token.state === 'active' || token.state === 'maker_left' ? (
        <Button
          type="button"
          variant="link"
          aria-label={`Revoke ${token.name}`}
          onClick={() => {
            if (confirm(`Revoke “${token.name}”? What uses it stops working at once.`)) {
              router.delete(`/employer/api/tokens/${token.id}`, { preserveScroll: true })
            }
          }}
        >
          Revoke
        </Button>
      ) : null}
    </li>
  )
}

function Tokens({ tokens, canAdd }: Pick<Props, 'tokens' | 'canAdd'>) {
  const [adding, setAdding] = useState(false)
  const [made, setMade] = useState<string | null>(null)
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Tokens</h2>
      <p className="text-sm text-slate-600">
        With a token a program of yours reads adverts and applications from this site, and can send
        in work of a project to be checked. It works for as long as the person who made it is an
        owner of the company.
      </p>
      {made ? <ShownOnce label="The new token" value={made} onDone={() => setMade(null)} /> : null}
      {tokens.length ? (
        <ul className="divide-y divide-slate-100 text-sm">
          {tokens.map((token) => (
            <TokenRow key={token.id} token={token} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-600">There are none yet.</p>
      )}
      {adding ? (
        <TokenForm
          onCancel={() => setAdding(false)}
          onMade={(token) => {
            setAdding(false)
            setMade(token)
            router.reload({ only: ['tokens'] })
          }}
        />
      ) : canAdd ? (
        <Button type="button" variant="secondary" onClick={() => setAdding(true)}>
          New token
        </Button>
      ) : null}
    </Card>
  )
}

function WebhookForm(props: { onMade: (secret: string) => void; onCancel: () => void }) {
  const [url, setUrl] = useState('')
  const [events, setEvents] = useState<ChosenEvent[]>(['application.received'])
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      const { secret } = await postJson<{ secret: string }>('/employer/api/webhooks', {
        url,
        events,
      })
      props.onMade(secret)
    } catch (error) {
      setProblem(problemOf(error))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 border-t border-slate-100 pt-4">
      <Field
        label="Address"
        name="webhookUrl"
        hint="It has to start with https:// and be on the public internet."
      >
        <TextInput
          name="webhookUrl"
          required
          inputMode="url"
          spellCheck={false}
          maxLength={500}
          placeholder="https://"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
        />
      </Field>
      <EventChoices value={events} onChange={setEvents} />
      {problem ? <Alert kind="error">{problem}</Alert> : null}
      <div className="flex gap-3">
        <Button disabled={busy}>Add the webhook</Button>
        <Button type="button" variant="secondary" onClick={props.onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function Webhooks({ webhooks, canAdd }: Pick<Props, 'webhooks' | 'canAdd'>) {
  const [adding, setAdding] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Webhooks</h2>
      <p className="text-sm text-slate-600">
        We tell an address of yours when something happens to an application. The message has the
        number of the application and nothing about the person; your program fetches the rest with a
        token.
      </p>
      {secret ? (
        <ShownOnce
          label="The secret that signs the messages"
          value={secret}
          onDone={() => setSecret(null)}
        />
      ) : null}
      {webhooks.length ? (
        <ul className="divide-y divide-slate-100 text-sm">
          {webhooks.map((webhook) => (
            <li key={webhook.id} className="space-y-1 py-3">
              <Link
                href={`/employer/api/webhooks/${webhook.id}`}
                className="font-medium break-all text-brand-700 hover:underline"
              >
                {webhook.url}
              </Link>
              <span className="block text-slate-600">
                {webhook.events.length ? webhook.events.join(', ') : 'only deletions'}
              </span>
              <WebhookState off={webhook.off} failingSince={webhook.failingSince} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-600">There are none yet.</p>
      )}
      {adding ? (
        <WebhookForm
          onCancel={() => setAdding(false)}
          onMade={(made) => {
            setAdding(false)
            setSecret(made)
            router.reload({ only: ['webhooks'] })
          }}
        />
      ) : canAdd ? (
        <Button type="button" variant="secondary" onClick={() => setAdding(true)}>
          New webhook
        </Button>
      ) : null}
    </Card>
  )
}

export default function Integrations(props: Props) {
  return (
    <AppLayout title="API and webhooks">
      <Link href="/employer/company" className="text-sm text-brand-700 hover:underline">
        Company
      </Link>
      <h1 className="text-2xl font-semibold">API and webhooks</h1>
      <div className="mt-1 mb-6 max-w-3xl space-y-2 text-sm text-slate-600">
        <p>
          For bringing applications into your own HR system, and for sending in work of a project to
          be checked. That is all it writes: moving an applicant is done here. What it offers is
          described at{' '}
          <a href="/api/v1/openapi.json" className="text-brand-700 underline">
            /api/v1/openapi.json
          </a>
          . Only owners see this page.
        </p>
        <p>
          You are responsible for the copies in your system. When a candidate deletes their account,
          their application is emptied here, and you have to delete your copy too. Interviews,
          scores, recordings, notes and a minimum pay cannot be fetched.
        </p>
      </div>
      {props.canAdd ? null : (
        <div className="mb-6">
          <Alert kind="info">
            Adding something needs a confirmed email address and a company that is not suspended.
          </Alert>
        </div>
      )}
      <div className="grid items-start gap-6 md:grid-cols-2">
        <Tokens tokens={props.tokens} canAdd={props.canAdd} />
        <Webhooks webhooks={props.webhooks} canAdd={props.canAdd} />
      </div>
    </AppLayout>
  )
}
