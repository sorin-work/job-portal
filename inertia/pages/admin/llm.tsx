import { router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import AdminVectors from '~/components/admin_vectors'
import { Alert, Button, Card, Field, Select, TextInput } from '~/components/ui'
import { PriceFields, priceText } from '~/components/llm_usage'
import {
  LLM_DEFAULT_VOICE,
  LLM_KINDS,
  LLM_PRESETS,
  LLM_PURPOSES,
  LLM_PURPOSE_KEYS,
  LLM_THINKING_TOKENS,
  LLM_TIMEOUT,
  isAudioPurpose,
  kindServes,
  needsOwnModel,
  type LlmKind,
  type LlmPageKind,
  type LlmPurpose,
} from '@domain/llm'
import type { VectorsOverview } from '@domain/meaning'

type Connection = {
  id: number
  name: string
  kind: LlmPageKind
  baseUrl: string
  model: string
  timeoutSeconds: number
  thinkingTokens: number
  inputPrice: number | null
  outputPrice: number | null
  voice: string | null
  enabled: boolean
  hasKey: boolean
  keyUnreadable: boolean
  keyHint: string
}

type Environment = {
  name: string
  kind: LlmKind
  baseUrl: string
  model: string
  hasKey: boolean
  keyHint: string
  inputPrice: number | null
  outputPrice: number | null
  problem: string | null
}

type Props = {
  connections: Connection[]
  environment: Environment | null
  assignments: Partial<Record<LlmPurpose, string>>
  available: Record<LlmPurpose, boolean>
  vectors: VectorsOverview
}

function keyText(connection: { hasKey: boolean; keyHint: string; keyUnreadable?: boolean }) {
  if (!connection.hasKey) return 'no key'
  if (connection.keyUnreadable) return 'key cannot be read, enter it again'
  return connection.keyHint ? `key ends in ${connection.keyHint}` : 'key saved'
}

function TestButton(props: { id: number | 'env'; name: string }) {
  const [waiting, setWaiting] = useState(false)
  return (
    <Button
      type="button"
      variant="link"
      disabled={waiting}
      aria-label={`Say hello to ${props.name}`}
      onClick={() =>
        router.post(
          `/admin/llm/connections/${props.id}/test`,
          {},
          {
            onStart: () => setWaiting(true),
            onFinish: () => setWaiting(false),
          }
        )
      }
    >
      {waiting ? 'Waiting for an answer…' : 'Say hello'}
    </Button>
  )
}

function ConnectionForm(props: { connection: Connection | null; onDone: () => void }) {
  const { connection } = props
  const form = useForm({
    name: connection?.name ?? '',
    kind: connection?.kind ?? ('openai_compatible' as LlmPageKind),
    baseUrl: connection?.baseUrl ?? '',
    model: connection?.model ?? '',
    apiKey: '',
    removeKey: false,
    timeoutSeconds: String(connection?.timeoutSeconds ?? LLM_TIMEOUT.default),
    thinkingTokens: String(connection?.thinkingTokens ?? LLM_THINKING_TOKENS.default),
    inputPrice: connection?.inputPrice?.toString() ?? '',
    outputPrice: connection?.outputPrice?.toString() ?? '',
    voice: connection?.voice ?? '',
    enabled: connection?.enabled ?? true,
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    const options = { preserveScroll: true, onSuccess: props.onDone }
    if (connection) form.put(`/admin/llm/connections/${connection.id}`, options)
    else form.post('/admin/llm/connections', options)
  }

  function fillIn(label: string) {
    const preset = LLM_PRESETS.find((item) => item.label === label)
    if (!preset) return
    form.setData((data) => ({
      ...data,
      kind: preset.kind,
      baseUrl: preset.baseUrl,
      name: data.name || preset.label,
    }))
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <h2 className="text-lg font-semibold">
        {connection ? `Edit ${connection.name}` : 'Add a model'}
      </h2>
      {connection ? null : (
        <Field label="Start from" name="preset" hint="Fills in the format and the address.">
          <Select name="preset" defaultValue="" onChange={(e) => fillIn(e.target.value)}>
            <option value="">Any other server</option>
            {LLM_PRESETS.map((preset) => (
              <option key={preset.label}>{preset.label}</option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Name" name="name" error={form.errors.name}>
        <TextInput
          name="name"
          required
          value={form.data.name}
          onChange={(e) => form.setData('name', e.target.value)}
        />
      </Field>
      <Field label="Format" name="kind" error={form.errors.kind}>
        <Select
          name="kind"
          value={form.data.kind}
          onChange={(e) => form.setData('kind', e.target.value as LlmPageKind)}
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
        hint="The base address of the API. For the OpenAI format it usually ends in /v1."
      >
        <TextInput
          name="baseUrl"
          required
          inputMode="url"
          spellCheck={false}
          placeholder="https://"
          value={form.data.baseUrl}
          onChange={(e) => form.setData('baseUrl', e.target.value)}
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
          onChange={(e) => form.setData('model', e.target.value)}
        />
      </Field>
      <Field
        label="API key"
        name="apiKey"
        error={form.errors.apiKey}
        hint={
          connection?.hasKey
            ? `Saved: ${keyText(connection)}. Leave empty to keep it.`
            : 'Leave empty if the server needs none.'
        }
      >
        <TextInput
          name="apiKey"
          type="password"
          autoComplete="off"
          disabled={form.data.removeKey}
          value={form.data.apiKey}
          onChange={(e) => form.setData('apiKey', e.target.value)}
        />
      </Field>
      {connection?.hasKey ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.data.removeKey}
            onChange={(e) =>
              form.setData((data) => ({ ...data, removeKey: e.target.checked, apiKey: '' }))
            }
          />
          Remove the saved key
        </label>
      ) : null}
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
          max={LLM_TIMEOUT.max}
          value={form.data.timeoutSeconds}
          onChange={(e) => form.setData('timeoutSeconds', e.target.value)}
        />
      </Field>
      <Field
        label="Room for thinking, in tokens"
        name="thinkingTokens"
        error={form.errors.thinkingTokens}
        hint="Reasoning models think before they answer, and that counts towards the limit. Raise it when answers come back empty; lower it for a small model with a short context."
      >
        <TextInput
          name="thinkingTokens"
          type="number"
          required
          min={LLM_THINKING_TOKENS.min}
          max={LLM_THINKING_TOKENS.max}
          value={form.data.thinkingTokens}
          onChange={(e) => form.setData('thinkingTokens', e.target.value)}
        />
      </Field>
      <PriceFields
        input={form.data.inputPrice}
        output={form.data.outputPrice}
        errors={form.errors}
        onChange={(field, value) => form.setData(field, value)}
      />
      {form.data.kind === 'openai_compatible' ? (
        <Field
          label="Voice"
          name="voice"
          error={form.errors.voice}
          hint={`Only for reading aloud: a voice the server knows. Empty is "${LLM_DEFAULT_VOICE}".`}
        >
          <TextInput
            name="voice"
            spellCheck={false}
            maxLength={100}
            value={form.data.voice}
            onChange={(e) => form.setData('voice', e.target.value)}
          />
        </Field>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={form.data.enabled}
          onChange={(e) => form.setData('enabled', e.target.checked)}
        />
        Switched on
      </label>
      <div className="flex gap-3">
        <Button disabled={form.processing}>{connection ? 'Save' : 'Add'}</Button>
        <Button type="button" variant="secondary" onClick={props.onDone}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

function Assignments(props: Props) {
  const form = useForm(
    Object.fromEntries(
      LLM_PURPOSE_KEYS.map((purpose) => [purpose, props.assignments[purpose] ?? ''])
    ) as Record<LlmPurpose, string>
  )

  function submit(event: FormEvent) {
    event.preventDefault()
    form.put('/admin/llm/assignments', { preserveScroll: true })
  }

  function emptyLabel(purpose: LlmPurpose) {
    if (purpose === 'speech') return "None, the browser's own voice"
    if (purpose === 'transcription') return 'None, answers are typed'
    if (purpose === 'embedding') return 'None, only skills and words count'
    if (purpose !== 'default') return `Same as "${LLM_PURPOSES.default}"`
    return props.environment ? 'Environment' : 'None'
  }

  function hint(purpose: LlmPurpose) {
    if (isAudioPurpose(purpose)) {
      return 'Needs a model for sound behind an OpenAI-compatible address, not a chat model.'
    }
    if (purpose === 'embedding') {
      return 'Needs a model for embeddings behind an OpenAI-compatible address, not a chat model. Anthropic has none.'
    }
    return props.available[purpose] ? undefined : 'No model right now: hidden in the app.'
  }

  // The LLM_* variables name one model, and that one is for chat.
  const envServes = (purpose: LlmPurpose) =>
    !!props.environment && (!needsOwnModel(purpose) || props.environment.kind === 'fake')

  return (
    <form onSubmit={submit} className="space-y-4">
      <h2 className="text-lg font-semibold">What does what</h2>
      {LLM_PURPOSE_KEYS.map((purpose) => (
        <Field
          key={purpose}
          label={LLM_PURPOSES[purpose]}
          name={purpose}
          error={form.errors[purpose]}
          hint={hint(purpose)}
        >
          <Select
            name={purpose}
            value={form.data[purpose]}
            onChange={(e) => form.setData(purpose, e.target.value)}
          >
            <option value="">{emptyLabel(purpose)}</option>
            {envServes(purpose) && (purpose !== 'default' || form.data.default === 'env') ? (
              <option value="env">Environment</option>
            ) : null}
            {!props.environment && form.data[purpose] === 'env' ? (
              <option value="env">Environment (not set any more)</option>
            ) : null}
            {props.connections
              .filter((connection) => kindServes(connection.kind, purpose))
              .map((connection) => (
                <option key={connection.id} value={connection.id}>
                  {connection.name}
                  {connection.enabled ? '' : ' (switched off)'}
                </option>
              ))}
          </Select>
        </Field>
      ))}
      <Button disabled={form.processing}>Save</Button>
    </form>
  )
}

export default function AdminLlm(props: Props) {
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const { connections, environment } = props
  const edited = connections.find((connection) => connection.id === editing) ?? null
  const formOpen = editing === 'new' || edited !== null

  return (
    <AppLayout title="AI models" wide>
      <h1 className="mb-4 text-2xl font-semibold">AI models</h1>
      <AdminNav />
      <p className="mb-6 max-w-3xl text-sm text-slate-600">
        Features that need a language model use the ones set up here. Whoever runs a model receives
        the text and the recordings sent to it, CVs and interviews included. Without a model those
        features are hidden.
      </p>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="p-0">
            {connections.length === 0 && !environment ? (
              <p className="p-5 text-sm text-slate-600">No model yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {environment ? (
                  <li className="flex flex-wrap items-start justify-between gap-3 p-4">
                    <span className="min-w-0 break-words">
                      <span className="font-medium">{environment.name}</span>
                      <span className="text-slate-500"> (LLM_* variables, read only)</span>
                      <span className="block text-slate-600">
                        {environment.model}
                        {environment.baseUrl ? ` at ${environment.baseUrl}` : ''}
                      </span>
                      <span className="block text-slate-500">
                        {keyText(environment)}, {priceText(environment)}
                      </span>
                      {environment.problem ? (
                        <span className="block text-red-700">{environment.problem}</span>
                      ) : null}
                    </span>
                    <TestButton id="env" name={environment.name} />
                  </li>
                ) : null}
                {connections.map((connection) => (
                  <li
                    key={connection.id}
                    className="flex flex-wrap items-start justify-between gap-3 p-4"
                  >
                    <span className="min-w-0 break-words">
                      <span className="font-medium">{connection.name}</span>
                      {connection.enabled ? null : (
                        <span className="text-amber-700"> (switched off)</span>
                      )}
                      <span className="block text-slate-600">
                        {connection.model} at {connection.baseUrl}
                      </span>
                      <span
                        className={connection.keyUnreadable ? 'text-red-700' : 'text-slate-500'}
                      >
                        {keyText(connection)}, {priceText(connection)}
                      </span>
                    </span>
                    <span className="flex gap-4">
                      <TestButton id={connection.id} name={connection.name} />
                      <Button
                        type="button"
                        variant="link"
                        aria-label={`Edit ${connection.name}`}
                        onClick={() => setEditing(connection.id)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="link"
                        aria-label={`Remove ${connection.name}`}
                        onClick={() => {
                          if (confirm(`Remove ${connection.name} and its key?`)) {
                            router.delete(`/admin/llm/connections/${connection.id}`, {
                              preserveScroll: true,
                            })
                          }
                        }}
                      >
                        Remove
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {formOpen ? (
            <Card>
              <ConnectionForm key={editing} connection={edited} onDone={() => setEditing(null)} />
            </Card>
          ) : (
            <Button type="button" onClick={() => setEditing('new')}>
              Add a model
            </Button>
          )}

          <AdminVectors vectors={props.vectors} />
        </div>

        <Card>
          {connections.length === 0 && !environment ? (
            <Alert kind="info">Add a model first, then choose here what it is used for.</Alert>
          ) : (
            // The key brings the selects up to date after a model was added.
            <Assignments key={JSON.stringify(props.assignments)} {...props} />
          )}
        </Card>
      </div>
    </AppLayout>
  )
}
