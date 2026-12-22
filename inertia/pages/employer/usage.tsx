import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select, TextInput } from '~/components/ui'
import {
  BudgetBar,
  MonthPicker,
  PriceFields,
  UnknownCostNote,
  UsageTable,
  priceText,
} from '~/components/llm_usage'
import {
  LLM_DEFAULT_URLS,
  LLM_KINDS,
  LLM_THINKING_TOKENS,
  LLM_TIMEOUT,
  type LlmPageKind,
} from '@domain/llm'
import {
  OWN_TIMEOUT_MAX,
  moneyText,
  resetText,
  type BudgetLevel,
  type UsageRow,
} from '@domain/llm_usage'

type Connection = {
  kind: LlmPageKind
  baseUrl: string
  model: string
  timeoutSeconds: number
  thinkingTokens: number
  inputPrice: number | null
  outputPrice: number | null
  hasKey: boolean
  keyUnreadable: boolean
  keyHint: string
}

type Line = UsageRow & { label: string }

type Props = {
  month: string
  months: string[]
  budget: {
    month: string
    amount: number | null
    spent: number
    level: BudgetLevel
  }
  usage: { site: Line[]; own: Line[] }
  connection: Connection | null
  canConnect: boolean
}

function keyText(connection: Connection) {
  if (!connection.hasKey) return 'no key'
  if (connection.keyUnreadable) return 'key cannot be read, enter it again'
  return connection.keyHint ? `key ends in ${connection.keyHint}` : 'key saved'
}

function BudgetCard({ budget, own }: { budget: Props['budget']; own: boolean }) {
  const { amount, spent, level } = budget
  return (
    <Card className="space-y-3">
      <h2 className="text-lg font-semibold">Budget this month</h2>
      {amount === null ? (
        <p className="text-sm text-slate-700">
          {moneyText(spent)} used. There is no limit for your company.
        </p>
      ) : (
        <>
          <BudgetBar spent={spent} amount={amount} />
          <p className="text-sm text-slate-700">
            {moneyText(spent)} of {moneyText(amount)} used. It starts again on{' '}
            {resetText(budget.month)}.
          </p>
        </>
      )}
      {level === 'reached' && !own ? (
        <Alert kind="info">
          The budget is used up. New interviews, scorecards, drafts and checks wait. Interviews that
          candidates have started go on to the end. For more, ask the people who run this site, or
          connect a model of your own.
        </Alert>
      ) : null}
      {own ? (
        <p className="text-sm text-slate-600">
          Your own model answers, and that does not count towards this budget. Interviews whose
          candidates agreed before companies could have their own model still use the one of this
          site.
        </p>
      ) : null}
    </Card>
  )
}

function ConnectionForm(props: { connection: Connection | null; onDone: () => void }) {
  const { connection } = props
  const form = useForm({
    kind: connection?.kind ?? ('openai_compatible' as LlmPageKind),
    baseUrl: connection?.baseUrl ?? LLM_DEFAULT_URLS.openai_compatible,
    model: connection?.model ?? '',
    apiKey: '',
    removeKey: false,
    timeoutSeconds: String(connection?.timeoutSeconds ?? LLM_TIMEOUT.default),
    thinkingTokens: String(connection?.thinkingTokens ?? LLM_THINKING_TOKENS.default),
    inputPrice: connection?.inputPrice?.toString() ?? '',
    outputPrice: connection?.outputPrice?.toString() ?? '',
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.put('/employer/usage/connection', { preserveScroll: true, onSuccess: props.onDone })
  }

  function changeKind(kind: LlmPageKind) {
    const untouched = Object.values(LLM_DEFAULT_URLS).includes(form.data.baseUrl)
    form.setData((data) => ({
      ...data,
      kind,
      baseUrl: untouched ? LLM_DEFAULT_URLS[kind] : data.baseUrl,
    }))
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Format" name="kind" error={form.errors.kind}>
        <Select
          name="kind"
          value={form.data.kind}
          onChange={(event) => changeKind(event.target.value as LlmPageKind)}
        >
          {Object.entries(LLM_KINDS).map(([kind, label]) => (
            <option key={kind} value={kind}>
              {label}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Address"
        name="baseUrl"
        error={form.errors.baseUrl}
        hint="The base address of the API. It has to start with https:// and be on the public internet."
      >
        <TextInput
          name="baseUrl"
          required
          inputMode="url"
          spellCheck={false}
          value={form.data.baseUrl}
          onChange={(event) => form.setData('baseUrl', event.target.value)}
        />
      </Field>
      <Field
        label="Model"
        name="model"
        error={form.errors.model}
        hint="The name exactly as the server knows it."
      >
        <TextInput
          name="model"
          required
          spellCheck={false}
          value={form.data.model}
          onChange={(event) => form.setData('model', event.target.value)}
        />
      </Field>
      <Field
        label="API key"
        name="apiKey"
        error={form.errors.apiKey}
        hint={
          connection?.hasKey
            ? `Saved: ${keyText(connection)}. Leave empty to keep it.`
            : 'Stored encrypted and never shown again.'
        }
      >
        <TextInput
          name="apiKey"
          type="password"
          autoComplete="off"
          disabled={form.data.removeKey}
          value={form.data.apiKey}
          onChange={(event) => form.setData('apiKey', event.target.value)}
        />
      </Field>
      {connection?.hasKey ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.data.removeKey}
            onChange={(event) =>
              form.setData((data) => ({ ...data, removeKey: event.target.checked, apiKey: '' }))
            }
          />
          Remove the saved key
        </label>
      ) : null}
      <PriceFields
        input={form.data.inputPrice}
        output={form.data.outputPrice}
        errors={form.errors}
        onChange={(field, value) => form.setData(field, value)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Seconds to wait for an answer"
          name="timeoutSeconds"
          error={form.errors.timeoutSeconds}
        >
          <TextInput
            name="timeoutSeconds"
            type="number"
            required
            min={LLM_TIMEOUT.min}
            max={OWN_TIMEOUT_MAX}
            value={form.data.timeoutSeconds}
            onChange={(event) => form.setData('timeoutSeconds', event.target.value)}
          />
        </Field>
        <Field
          label="Room for thinking, in tokens"
          name="thinkingTokens"
          error={form.errors.thinkingTokens}
          hint="Raise it when answers come back empty."
        >
          <TextInput
            name="thinkingTokens"
            type="number"
            required
            min={LLM_THINKING_TOKENS.min}
            max={LLM_THINKING_TOKENS.max}
            value={form.data.thinkingTokens}
            onChange={(event) => form.setData('thinkingTokens', event.target.value)}
          />
        </Field>
      </div>
      <div className="flex gap-3">
        <Button disabled={form.processing}>Save</Button>
        <Button type="button" variant="secondary" onClick={props.onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function OwnModelCard({ connection, canConnect }: Pick<Props, 'connection' | 'canConnect'>) {
  const [editing, setEditing] = useState(false)
  const [waiting, setWaiting] = useState(false)
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Your own model</h2>
      <p className="text-sm text-slate-600">
        With a key of your own, interviews, scorecards, drafts and checks of your company go to the
        provider you choose, and you pay that provider. It receives your adverts and what candidates
        write in interviews, so your agreement with it has to cover that. If it does not answer, the
        model of this site does not step in.
      </p>
      {editing ? (
        <ConnectionForm connection={connection} onDone={() => setEditing(false)} />
      ) : connection ? (
        <>
          <p className="text-sm break-words">
            <span className="font-medium">{connection.model}</span> at {connection.baseUrl}
            <span
              className={connection.keyUnreadable ? 'block text-red-700' : 'block text-slate-500'}
            >
              {keyText(connection)}, {priceText(connection)}
            </span>
          </p>
          <div className="flex flex-wrap gap-4">
            {canConnect ? (
              <>
                <Button
                  type="button"
                  variant="link"
                  disabled={waiting}
                  onClick={() =>
                    router.post(
                      '/employer/usage/connection/test',
                      {},
                      {
                        preserveScroll: true,
                        onStart: () => setWaiting(true),
                        onFinish: () => setWaiting(false),
                      }
                    )
                  }
                >
                  {waiting ? 'Waiting for an answer…' : 'Say hello'}
                </Button>
                <Button type="button" variant="link" onClick={() => setEditing(true)}>
                  Edit
                </Button>
              </>
            ) : null}
            <Button
              type="button"
              variant="link"
              onClick={() => {
                const question =
                  'Remove your model and its key? The model of this site is used again, within your budget.'
                if (confirm(question)) {
                  router.delete('/employer/usage/connection', { preserveScroll: true })
                }
              }}
            >
              Remove
            </Button>
          </div>
        </>
      ) : canConnect ? (
        <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
          Connect a model
        </Button>
      ) : (
        <p className="text-sm text-slate-600">
          This needs a confirmed email address and a company that is not suspended.
        </p>
      )}
    </Card>
  )
}

export default function EmployerUsage(props: Props) {
  const { usage, connection } = props
  return (
    <AppLayout title="AI usage" wide>
      <Link href="/employer/company" className="text-sm text-brand-700 hover:underline">
        Company
      </Link>
      <h1 className="text-2xl font-semibold">AI usage</h1>
      <p className="mt-1 mb-6 max-w-3xl text-sm text-slate-600">
        What interviews, scorecards, drafts and checks of adverts cost. Only owners see this page.
        It counts calls and tokens and keeps nothing of what was written, or about whom.
      </p>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <MonthPicker month={props.month} months={props.months} href="/employer/usage" />
          <section>
            <h2 className="mb-2 text-lg font-semibold">Models of this site</h2>
            <Card className="p-0">
              <UsageTable
                caption="Calls to the models of this site"
                first="For"
                rows={usage.site}
              />
            </Card>
            <UnknownCostNote rows={usage.site} />
          </section>
          {usage.own.length > 0 ? (
            <section>
              <h2 className="mb-2 text-lg font-semibold">Your own model</h2>
              <Card className="p-0">
                <UsageTable caption="Calls to your own model" first="For" rows={usage.own} />
              </Card>
              <UnknownCostNote rows={usage.own} />
            </section>
          ) : null}
          <p className="text-xs text-slate-500">
            Costs are worked out from the tokens and the price set for each model. The bill of the
            provider is what counts. Months are in UTC.
          </p>
        </div>
        <div className="space-y-6">
          <BudgetCard budget={props.budget} own={connection !== null} />
          <OwnModelCard connection={connection} canConnect={props.canConnect} />
        </div>
      </div>
    </AppLayout>
  )
}
