# Language models

Some features need a language model. Which one is up to whoever runs the
copy: a hosted one, or one on the same machine so that no CV leaves the
building. Without any, those features are hidden and the rest works.

## Connecting one

An admin adds models on `/admin/llm`, tests them with "Say hello" and
chooses what each is used for. The first one added does everything until
you say otherwise. Two formats cover nearly every server:

- **OpenAI-compatible**: `POST <address>/chat/completions`. Spoken by
  OpenAI, OpenRouter, Gemini, Mistral, Groq, Ollama, vLLM, LM Studio and
  many more.
- **Anthropic**: `POST <address>/v1/messages`.

The address and the model name are free text and the key is optional.

| Server            | Format            | Address                                | Model, for example       | Key      |
| ----------------- | ----------------- | -------------------------------------- | ------------------------ | -------- |
| Ollama            | OpenAI-compatible | `http://localhost:11434/v1`            | `llama3.1:8b`            | none     |
| Ollama, see below | OpenAI-compatible | `http://host.docker.internal:11434/v1` | `llama3.1:8b`            | none     |
| OpenAI            | OpenAI-compatible | `https://api.openai.com/v1`            | `gpt-4o-mini`            | required |
| OpenRouter        | OpenAI-compatible | `https://openrouter.ai/api/v1`         | `mistralai/mistral-nemo` | required |
| Anthropic         | Anthropic         | `https://api.anthropic.com`            | `claude-opus-5-6`        | required |

Model names change often; take the current one from the provider's list.
Only what every server understands is sent: the model, the messages with one
`system` message, and the token limit. No JSON mode, no temperature.

### With environment variables

The same as a page, for people who prefer configuration. It shows up on
`/admin/llm` as "Environment", read only, and is the default until another
model is chosen there.

| Variable              | Default                                    |                                       |
| --------------------- | ------------------------------------------ | ------------------------------------- |
| `LLM_MODEL`           | (none)                                     | Required, the others are optional     |
| `LLM_KIND`            | `openai_compatible`                        | or `anthropic`, or `fake` (see below) |
| `LLM_BASE_URL`        | OpenAI or Anthropic, depending on the kind |                                       |
| `LLM_API_KEY`         | (none)                                     |                                       |
| `LLM_TIMEOUT`         | `60`                                       | Seconds to wait, 5 to 300             |
| `LLM_THINKING_TOKENS` | `4000`                                     | Room for thinking, see below          |
| `LLM_INPUT_PRICE`     | (unknown)                                  | Dollars per million tokens sent       |
| `LLM_OUTPUT_PRICE`    | (unknown)                                  | Dollars per million tokens written    |

```bash
# Ollama
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=llama3.1:8b

# OpenAI
LLM_MODEL=gpt-4o-mini
LLM_API_KEY=sk-...

# OpenRouter
LLM_BASE_URL=https://openrouter.ai/api/v1
LLM_MODEL=mistralai/mistral-nemo
LLM_API_KEY=sk-or-...

# Anthropic
LLM_KIND=anthropic
LLM_MODEL=claude-opus-5-6
LLM_API_KEY=sk-ant-...
```

Docker compose passes these variables on from your shell or a `.env` file
next to `docker-compose.yml`.

### A model on the host, the app in Docker

Inside a container `localhost` is the container. The compose file makes the
host reachable as `host.docker.internal`, on Linux too, so the address is
`http://host.docker.internal:11434/v1`.

On Linux, Ollama listens on 127.0.0.1 only and containers do not get
through. Let it listen on the address of the Docker bridge (usually
`172.17.0.1`, see `ip addr show docker0`):

```bash
sudo systemctl edit ollama
# [Service]
# Environment="OLLAMA_HOST=172.17.0.1"
sudo systemctl restart ollama
```

`0.0.0.0` works as well, but opens the model to your whole network. A
firewall on the host may also need to let the containers in.

### Reasoning models and empty answers

Models that think before they answer count the thinking towards the token
limit. Each connection therefore has room for thinking that is added to what
a feature asks for. When a test says that the model used up its limit, raise
it. For a small model with a short context, lower it: some servers refuse a
request whose limit does not fit.

`max_tokens` is sent as the limit, or `max_completion_tokens` to OpenAI
itself and to any model that refuses the older name.

### Without a model

`LLM_KIND=fake` answers with canned text from `app/services/llm/fake.ts`, to
click through a feature in development. It is refused in production, which
includes the compose setup.

## What to know about it

- **Who receives the text.** Everything a feature sends goes to whoever runs
  the model. Give `cv_import`, `interview`, `scoring` and `rejection` a model of your own if that
  matters. A purpose whose model is switched off stops; it never falls back
  to another one, and a model in use cannot be deleted.
- **Keys** are encrypted with `APP_KEY` and never sent back to the page. With
  a new `APP_KEY` they have to be entered again. Pointing a connection at
  another server asks for the key again as well.
- **Addresses** are requests from the server to wherever an admin says,
  including localhost and your network. Redirects are not followed.
- **Costs.** Every call is counted, without what was said. Enter prices to see
  what it costs and to give companies a budget. A company can also bring a
  model of its own. See [llm-usage.md](llm-usage.md).
- **The log** has purpose, model, duration, token counts and the kind of
  failure, never prompts, answers or what a server said.

## Models for sound

Two purposes need a model that listens or speaks: "Writing down spoken
answers" and "Reading questions aloud". A chat model cannot do that, so they
never fall back to the default or to the `LLM_*` variables, and stay off until
a connection is chosen for them on `/admin/llm`. It has to be an
OpenAI-compatible one; Anthropic's API has nothing for sound and is not
offered. Servers, addresses and the code are in
[spoken-interviews.md](spoken-interviews.md#models).

"Matching by meaning" needs a model for embeddings and works the same way, see
[semantic-matching.md](semantic-matching.md).

## Using it from the code

```ts
import { completeJson, completeText, llmAvailable, LlmError } from '#services/llm/index'
import { untrusted } from '#domain/llm'

if (!(await llmAvailable('scoring'))) return // hide the feature

const { data, model, connectionName } = await completeJson({
  purpose: 'scoring',
  system: 'Rate the answer from 1 to 5. JSON: {"score": number, "why": string}',
  messages: [{ role: 'user', content: untrusted('answer', answer.body) }],
  validator: vine.compile(vine.object({ score: vine.number().range([1, 5]), why: vine.string() })),
  maxTokens: 500,
})
```

- **Purposes** are listed in `app/domain/llm.ts`: `default`, `interview`,
  `practice`, `scoring`, `cv_import`, `drafting`, `rejection`, and the two for sound, `transcription`
  and `speech`, `embedding` and `advert_question`.
- **For whom**: calls on behalf of a company pass `{ companyId }` as the second
  argument. That finds the company's own model and counts towards its budget,
  see [llm-usage.md](llm-usage.md#using-it-from-the-code).
- **Text from people** goes into `messages` through `untrusted(label, text)`,
  never into `system`. The rule that fenced text is not an instruction is
  added by itself. It lowers the risk and does not remove it, so check what
  comes back.
- **`messages`** may start with the assistant or be empty; they are put into
  an order every server accepts.
- **`completeText`** returns `{ text, truncated, model, connectionName, usage }`.
  `truncated` means that the text stops at the limit. `usage` has
  `inputTokens` and `outputTokens`, null when the server does not say.
- **`completeJson`** returns the same with `data`, typed by the validator. Say
  in `system` which fields you want. An answer that does not fit goes back
  once with the reason. Optional fields may be null in the answer.
- **`maxTokens`** is for the answer alone (2000 if you leave it out).
- **Errors** extend `LlmError`; their `message` can be shown to anyone and
  `retryable` says whether trying again can help. `LlmUnavailable`: nothing
  set up, or, as `LlmBudgetReached`, the company's budget is used up.
  `LlmFailed`: no answer, with a `reason` such as `timeout`, `busy`,
  `setup`, `token_limit` or `refused`. `LlmBadAnswer`: twice not the JSON
  asked for. Timeouts, 429 and 5xx have had their second try by then.
- **Waiting** can take minutes, twice the timeout at worst and twice that
  for JSON that needs a repair. Save what the person typed first, and never
  hold a transaction or a row lock during a call.

In tests, `fakeLlm()` from `tests/helpers.ts` answers instead:

```ts
const llm = fakeLlm()
llm.answer('interview', 'What did you build?', new LlmFailed('timeout'))
llm.answer('scoring', { score: 4, why: 'Clear.' })
// ... requests ...
assert.include(llm.calls[0].prompt, 'Berlin')
```

`fakeLlm({ available: false })` is an app without a model. Everything is back
to normal when the test ends. A model in your `.env` is never used by tests.

A third format is one file next to `openai.ts` and `anthropic.ts`, a line in
`adapterFor` and an entry in `LLM_KINDS`.
