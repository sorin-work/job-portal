# AI usage, budgets and a company's own model

Models cost money per call. The app counts every call, works out what it
cost, keeps each company within a monthly budget, and lets a company bring a
model of its own that it pays for itself. Setting up the site's models is in
[llm.md](llm.md).

## Trying it

```bash
LLM_KIND=fake LLM_MODEL=fake LLM_INPUT_PRICE=1000 LLM_OUTPUT_PRICE=1000 npm run dev
```

The canned model counts four characters as a token, so at this price a few
drafts cost some dollars. As an admin, give the demo company a budget on
`/admin/usage`. As its owner, look at `/employer/usage`, linked from
"Company".

## What is counted

One row in `llm_calls` per request to a model: purpose, company or none,
connection and model, tokens, duration, how it ended (`answered` or the reason
of the failure) and the cost. There is no column for the prompt, the answer
or the person it was about. Every try counts: a second try after a timeout and
the correction of broken JSON are rows of their own. The scheduler deletes
rows after thirteen months.

**Money** is in US dollars and in whole numbers. A price is stored in
millionths of a dollar per million tokens, a cost in billionths of a dollar,
rounded up. The cost is worked out when the call ends, so a new price does
not change the past. Months are calendar months in UTC.

**Unknown is not zero.** A cost is unknown when the connection has no price
or the server does not report its tokens. The pages then say "unknown" or "at
least", with the number of such calls. They are not part of the budget: a
budget only works with prices and a server that counts. A price of 0 means
that the model is free; it is never stopped by a budget.

The numbers are an estimate. Discounts for cached input, minimum charges and
answers that arrive after a timeout are only on the provider's bill.

### Which company a call belongs to

| Call                                        | Company                  |
| ------------------------------------------- | ------------------------ |
| Interview, trial run, scorecard             | The one with the advert  |
| Drafting and checking an advert             | The one of the member    |
| Drafting what to tell a rejected applicant  | The one of the member    |
| Answering a question about an advert        | The one with the advert  |
| Reading a CV                                | None                     |
| Practice interview                          | None                     |
| "Say hello" to one of the site's models     | None                     |
| "Say hello" to a company's own model        | That company, as its own |
| Anything that calls without an `LlmContext` | None                     |

**Reading CVs** is for the candidate, who may apply to nobody or to twenty
companies. Charging one of them would be arbitrary, so it is the site's own
cost: a line of its own on the admin page, no budget, never sent to a
company's own model, and held in check by the limit of ten a day per account.

## Prices

On `/admin/llm` for each connection, or `LLM_INPUT_PRICE` and
`LLM_OUTPUT_PRICE` for the one from the environment, both in dollars per
million tokens, up to six decimals. Enter both or neither.

## Budgets

On `/admin/usage` an admin sets a default for all companies and an amount, or
"no limit", for single ones. Without any there is no limit. With 0 a company
can only use a model of its own.

At 80 percent the owners get an email, and another one when it is used up. It
is one of each per month and amount, so a raised budget warns again. When it
is used up:

- **New interviews wait.** Applicants can still be invited. Their page says
  that interviews are paused, without a word about money, and the invitation
  stays open until 14 days into the next month.
- **Running interviews finish**, and so does one the team lets continue.
- **Scorecards** wait and are made by the scheduler afterwards. One that has
  begun is finished.
- **Drafts, checks and trial runs** answer with the reason.
- **Questions about adverts** go to the team. Visitors get no more than a
  quarter of the budget, so they stop earlier, see
  [advert-questions.md](advert-questions.md#what-it-can-cost).

### How far a budget can be exceeded

The sum is read before a call and grows after it. There is no lock and no
reservation: a reservation would have to assume the longest possible answer
and would stop companies well below their budget. So the budget is a point at
which nothing new begins, not a ceiling. Above it come

1. the calls under way at that moment: each of them with at most its input,
   its token limit and the room for thinking, and up to four requests when
   retries and a correction are needed;
2. the rest of every interview that has started, at most 25 questions each;
3. the rest of the scorecards that have begun, at most 8 topics each.

The second is the largest. At $1 and $5 per million tokens a request with
4,000 tokens of input and 300 of output costs about half a cent, so ten
running interviews with twelve questions left add roughly 70 cents. The
worst case, a model that thinks up to its limit of 4,000 tokens every time, is
about five times that. Set the budget a little below what must not be
exceeded, and a hard limit at the provider.

Not in the sum at all: calls of unknown cost, see above.

## A company's own model

Owners with a confirmed email address connect one on `/employer/usage`. It then
answers for interviews, scorecards, drafts and checks of that company, and for
questions about its adverts
(`OWN_MODEL_PURPOSES`), is counted separately and does not touch the budget.

- When it fails, the site's model does not step in, for the same reason as
  between the site's own connections: somebody chose where the text goes.
  Removing it goes back to the site's model.
- A purpose that is not in `OWN_MODEL_PURPOSES` goes to the site's model and
  counts towards the budget.
- Candidates are told before an interview that the company may have its own
  model (`INTERVIEW_TERMS` 3). Answers of people who agreed to an earlier
  explanation still go to the site's model only (`TERMS_WITH_OWN_MODEL`).
- The key is encrypted with `APP_KEY`, never sent to the page, and has to be
  entered again when the address leads to another server. It is deleted with
  the connection, and when the last member leaves the company or deletes
  their account.
- The activity log has who saved, tested or removed it, with server, model,
  prices and whether the key was new, kept or removed. Members can read the
  log, but only owners see the usage page.
- Its failure or slowness does not stop the scorecards of other companies
  that are due in the same round. The scheduler still works one after the
  other, so a slow one delays them; the wait is limited to 120 seconds per
  request.

## Requests to addresses from strangers

`app/services/safe_fetch.ts` is for every request to an address that somebody
outside typed in. The site's own connections do not use it: an admin may
point them at localhost.

```ts
import { SafeFetchError, safeFetch } from '#services/safe_fetch'

const { status, headers, text } = await safeFetch('https://example.com/hook', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(event),
  timeoutMs: 10_000,
  maxBytes: 64 * 1024,
})
```

- https only, no user name in the address.
- The name is looked up once, and every address it has must be public. The
  connection goes to the address that was checked, so a name that changes in
  between ("DNS rebinding") does not help. The certificate must be for the
  name.
- Public means what `isPublicAddress` in `app/domain/public_address.ts` lets
  through: no private, loopback, link-local, carrier, documentation, multicast
  or reserved range, no metadata service (Azure's looks public and is listed
  by hand), and of IPv6 only global unicast. Forms that wrap an IPv4 address
  (mapped, NAT64, 6to4, Teredo) are refused altogether. On a server with only
  IPv6 behind NAT64, targets with only IPv4 can therefore not be reached.
- Redirects are not followed; the caller gets the 3xx.
- One deadline for looking up, connecting, sending and reading, and a limit
  for the answer. No compression is accepted.
- It throws `SafeFetchError` with a `reason`: `address`, `timeout`,
  `unreachable` or `too_large`. The message can be shown. A name that does
  not exist and one that leads to a private address sound the same.
- `publicUrlProblem(url)` is for forms: it catches the obvious without looking
  anything up. The real check is the one at the time of the request.
- Not covered: the server's own public address counts as public, and any port
  is allowed.

`createSafeFetch(parts)` exists for tests, which need a server on the same
machine.

## Using it from the code

`completeText`, `completeJson`, `llmAvailable` and `llmBlock` take an optional
second argument:

```ts
type LlmContext = {
  companyId?: number | null // whose budget and whose own model
  underway?: boolean // part of something that has begun: no budget check
  ownModel?: boolean // false: never the company's own model
}
```

- `llmAvailable(purpose, context)` is about whether a model is there, for
  hiding a feature. It stays true when the budget is used up.
- `llmBlock(purpose, context)` is `'unavailable'`, `'budget'` or null, for
  features that explain themselves. `errorOfBlock(block)` has the words.
- With the budget used up the calls throw `LlmBudgetReached`. It extends
  `LlmUnavailable`, since no model was asked either.
- A call that does not go through `completeText` or `completeJson`, such as
  one for speech, is counted with `recordCall` from
  `app/services/llm/calls.ts`.

## Routes

| Route                                   | Who    | What                              |
| --------------------------------------- | ------ | --------------------------------- |
| `GET /employer/usage?month=2026-12`     | owners | Usage, budget and own model       |
| `PUT /employer/usage/connection`        | owners | Save the own model                |
| `DELETE /employer/usage/connection`     | owners | Remove it and its key             |
| `POST /employer/usage/connection/test`  | owners | "Say hello", 20 an hour a company |
| `GET /admin/usage?month=2026-12&q=`     | admins | Costs of the site, budgets        |
| `PUT /admin/usage/budget`               | admins | The default budget                |
| `PUT /admin/usage/companies/:id/budget` | admins | The budget of one company         |

A budget is `{ "mode": "amount", "dollars": 50 }`, `{ "mode": "none" }` for no
limit, or for one company `{ "mode": "default" }`.

## Tables

- `llm_calls`: `purpose`, `company_id`, `own_connection`, `connection_id`,
  `connection_name`, `model`, `input_tokens`, `output_tokens`, `duration_ms`,
  `outcome`, `cost`, `created_at`. Null tokens and a null cost are unknown.
- `llm_connections.input_price`, `output_price`: null when nobody said.
- `llm_budgets`: `company_id` (null for the default) and `amount` (null for no
  limit).
- `llm_budget_notices`: which email went out for which company, month, level
  and amount.
- `company_llm_connections`: one row per company at most (`company_id` is the
  key), with the same columns as `llm_connections`. It is a table of its own
  so that no assignment can use one company's key for others.
