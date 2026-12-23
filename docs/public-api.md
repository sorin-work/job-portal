# Public API and webhooks

A company can bring its adverts and applications into a system of its own,
such as an HR system. The API answers questions; webhooks say when it is
worth asking. The first half of this page is for whoever writes that program,
[the second](#how-it-works-inside) for whoever works on this app.

The API only reads. Creating adverts, moving applicants and writing to
candidates is done on the site.

## Getting in

An owner of the company makes a token on **Company → API and webhooks**
(`/employer/api`), chooses what it may do, and copies it. It is shown once.

```bash
export TOKEN=jobportal_…
curl -H "Authorization: Bearer $TOKEN" https://jobs.example.com/api/v1/jobs
```

| Scope               | What for                                                |
| ------------------- | ------------------------------------------------------- |
| `jobs:read`         | Adverts, drafts and closed ones too                     |
| `applications:read` | Applications, with contact details, answers and profile |
| `cvs:read`          | CV files                                                |

- **The token belongs in the header.** One in the address is refused, because
  addresses are written to logs. Revoke a token that was in one.
- **It is a key to everybody who applied.** Keep it on a server and out of
  browsers, apps and repositories. Pages of other sites cannot call the API
  (there is no CORS). For a list of open adverts on your website there is one
  without a token, see [embedded-jobs.md](embedded-jobs.md). All tokens begin with `jobportal_`, so that scanners for
  leaked secrets can find them.
- **It ends** on the day chosen for it, when an owner revokes it, and when the
  person who made it is no owner of the company any more, since they know it.
  Before somebody leaves, another owner makes a new token. It does not work
  while the company is suspended.

## Requests

| Address                     | Scope               | Answers                                           |
| --------------------------- | ------------------- | ------------------------------------------------- |
| `GET /jobs`                 | `jobs:read`         | Adverts, the newest first. Filter: `state`        |
| `GET /jobs/{id}`            | `jobs:read`         | One, with its text and questions                  |
| `GET /applications`         | `applications:read` | Applications. Filters: `job_id`, `stage`          |
| `GET /applications/{id}`    | `applications:read` | One, with cover letter, answers, profile, CV name |
| `GET /applications/{id}/cv` | `cvs:read`          | A link to the CV for five minutes                 |
| `GET /openapi.json`         | none                | All of this for programs, as OpenAPI 3.1          |

Everything is below `/api/v1`. The fields and their types are in
`openapi.json`, which tools such as Swagger UI or a client generator read.
Times are in UTC, such as `2027-01-31T08:00:00.000Z`. Every field is always
there; what is not known is `null`.

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "https://jobs.example.com/api/v1/applications?stage=new&limit=2"
```

```json
{
  "data": [
    {
      "id": 1042,
      "job_id": 17,
      "stage": "new",
      "applied_at": "2027-01-31T08:00:00.000Z",
      "updated_at": "2027-01-31T08:00:00.000Z",
      "withdrawn_at": null,
      "erased_at": null,
      "url": "https://jobs.example.com/employer/applications/1042",
      "personal_data": "included",
      "candidate": {
        "name": "Casey Candidate",
        "email": "casey@example.com",
        "phone": null,
        "headline": "Backend developer"
      }
    }
  ],
  "next_cursor": "ct1"
}
```

### Pages

`limit` is 50 unless you ask for 1 to 100. Send `next_cursor` back as `cursor`,
with the same filters, until it is `null`. Do not put one together yourself.

### Only what changed

`updated_since=2027-01-31T08:00:00Z` answers what is new or has changed since
then: another stage, withdrawn, erased. Remember when your last round began
and go back five minutes from there, because a change can take a moment until
it is visible. A `+` in a time has to be written `%2B`.

### The CV

```bash
URL=$(curl -s -H "Authorization: Bearer $TOKEN" \
  https://jobs.example.com/api/v1/applications/1042/cv | jq -r .data.url)
curl -o cv.pdf "$URL"
```

The link needs no token, so treat it like one. It works for five minutes, and
not if the token that asked for it is revoked in between. It is a file that a
stranger uploaded: look at it with the care that calls for.

### Personal data

`personal_data` on an application says what you got:

| Value          | What it means                                                                                                                                            |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `included`     | What the candidate sent                                                                                                                                  |
| `erased`       | They deleted their account; `erased_at` says when. The CV answers `410`. **Delete your copy.**                                                           |
| `on_site_only` | They applied when the form did not say yet that you may fetch the application. You get the advert, the stage and the dates; the rest is only on the site |

With a copy in your system you are responsible for it: how long you keep it,
who reads it, and deleting it when the candidate or the law asks for that.

These never leave the site: interviews and what was said in them, scores,
recordings, videos, code, how answers were written, notes and ratings of the
team, what an applicant was told with a rejection, whether an identity was
checked, passed skill tests, and a minimum pay, even one that was shared with
you. Candidates were told that people of your company read these here, or that
they are private.

### Errors

```json
{ "error": { "code": "invalid_request", "message": "…", "parameter": "stage" } }
```

Write programs against the code. The message is for people and may change.

| Status | Codes                                                                                  |
| ------ | -------------------------------------------------------------------------------------- |
| 400    | `invalid_request` (also for a parameter that does not exist), `token_in_url`           |
| 401    | `missing_token`, `invalid_token`, `token_revoked`, `token_expired`, `token_maker_left` |
| 403    | `insufficient_scope`, `company_suspended`                                              |
| 404    | `not_found`, also for records of another company                                       |
| 405    | `read_only`                                                                            |
| 410    | `application_erased`                                                                   |
| 429    | `rate_limited`                                                                         |
| 500    | `server_error`                                                                         |

### Limits

A token may send 120 requests a minute. Every answer has
`X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset`, the
seconds until it starts again. After a 429 wait as many seconds as
`Retry-After` says.

### What stays and what may change

Within `v1` no field, value or code is removed or gets another meaning. New
ones may be added at any time, so ignore what you do not know. That holds for
events as well.

## Webhooks

An owner adds an address on the same page and chooses the events. It must
start with `https://`, have a valid certificate and be on the public internet.
To try it on your own machine, use a tunnel.

| Event                   | When                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `application.received`  | Somebody applied, or said yes to an invitation                                         |
| `application.moved`     | Your team moved an application to another stage                                        |
| `application.withdrawn` | The candidate withdrew it                                                              |
| `interview.finished`    | A written interview is over, for whatever reason. It can be continued and finish again |
| `application.erased`    | The candidate deleted their account. Always sent. **Delete your copy.**                |
| `webhook.test`          | Somebody pressed "Send a test"                                                         |

```http
POST /hooks/job-portal HTTP/1.1
Content-Type: application/json
Webhook-Id: 6a0f7e0e-7c57-4c8e-9f0e-3f3c1f0f7a10
Webhook-Timestamp: 1801382400
Webhook-Signature: v1,K5oZfzN95Z9UVu1EsfQmfVNQhnkZ2pj9o9NDN/H/pI4=

{"id":"6a0f7e0e-7c57-4c8e-9f0e-3f3c1f0f7a10","type":"application.moved","created_at":"2027-01-31T08:00:00.000Z","data":{"application_id":1042,"job_id":17}}
```

There is no name in it and not the new stage either. Fetch
`/applications/1042` to see how things are now.

### What to rely on, and what not

- **Answer quickly.** Any `2xx` within ten seconds counts. Put the event
  somewhere and answer, then do the work. The answer is not read, but more
  than 64 KB counts as a failure. Redirects are not followed.
- **An event can arrive twice**, for example when your answer got lost.
  `Webhook-Id` is the same each time; remember those of the last few days.
- **The order is not guaranteed.** "Withdrawn" can arrive before "received".
  That is why an event says only that something happened: what you fetch
  afterwards is always the latest.
- **Failures are tried again** after 1, 5 and 30 minutes and 2, 6, 12 and 24
  hours, eight tries in all. When a server has just let us wait for ten
  seconds, other events for it skip a try. So they do after a 429 or 503 with
  `Retry-After`, until that time is over; only the last try goes out anyway. An address that has accepted
  nothing for three days is switched off, and the owners get an email.
- **What happens while it is off is not sent later**, except
  `application.erased`: that is kept and sent when it is on again, and tried
  every day if it fails. Fetch the rest with `updated_since`. The same goes for
  what happened while the company was suspended.

So a program that must not miss anything also asks with `updated_since`, say
once a night.

### Checking the signature

Anybody can send something to your address. Check the signature before you
believe it, over the body exactly as it arrived, before anything parses it.
We follow [Standard Webhooks](https://www.standardwebhooks.com), so its
libraries work with the secret as it is. Without a library, in Node.js:

```js
import { createHmac, timingSafeEqual } from 'node:crypto'

/** `headers` with names in lower case, `body` as text, `secret` as it was shown. */
export function isFromJobPortal(headers, body, secret) {
  const id = headers['webhook-id']
  const timestamp = headers['webhook-timestamp']
  const signatures = headers['webhook-signature']
  if (!id || !timestamp || !signatures) return false

  // Five minutes: otherwise somebody could send a message they once saw again.
  if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) < 300)) return false

  const key = Buffer.from(secret.replace('whsec_', ''), 'base64')
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest()
  // Two for a day after the secret was changed. One that fits is enough.
  return signatures.split(' ').some((entry) => {
    const [version, value = ''] = entry.split(',')
    const given = Buffer.from(value, 'base64')
    return version === 'v1' && given.length === expected.length && timingSafeEqual(given, expected)
  })
}
```

In Python:

```python
import base64, hashlib, hmac, time

def is_from_job_portal(headers, body: bytes, secret: str) -> bool:
    event_id = headers.get("webhook-id", "")
    timestamp = headers.get("webhook-timestamp", "")
    if not event_id or not timestamp.isdigit() or abs(time.time() - int(timestamp)) > 300:
        return False
    key = base64.b64decode(secret.removeprefix("whsec_"))
    signed = f"{event_id}.{timestamp}.".encode() + body
    expected = "v1," + base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()
    given = headers.get("webhook-signature", "").split(" ")
    return any(hmac.compare_digest(expected.encode(), entry.encode()) for entry in given)
```

A **new secret** can be made on the page of the webhook. For 24 hours every
message is signed with both, so there is time to change yours. Do it when
somebody who knows the secret leaves.

### The log

The page of a webhook has what was sent in the last thirty days, how your
server answered and how often it was tried. "Send again" sends an event once
more with the same id; one that waits for its next try goes at once.

## How it works inside

### Trying it

Sign in as `demo@example.com`, make a token on `/employer/api` and use it with
`curl`. A webhook to your own machine is refused on purpose; the log then
says so. The tests have a stand-in, `setWebhookFetch` in
`app/services/webhook_service.ts`. No variables have to be set.

### What may leave the site

`app/presenters/public_api_presenter.ts` names every field. The test "every
column is decided about" lists the columns of the tables behind it, each with
"goes out" or the reason why not, and fails for a new one. So whoever adds a
column to `jobs`, `applications`, `application_answers` or
`screening_questions` decides about it. The copies in JSON columns are covered
by types: the samples in that test have to name every field.

A new field also goes into `app/services/public_api/openapi.ts`; the tests
compare the description with the routes and with real answers, field by field.

**Who agreed.** Both forms that send an application say that the company may
fetch it (`inertia/components/fetch_note.tsx`), and `insertApplication` marks
the row as `applications.fetchable`. Rows from before were told that nothing
but an anonymous line stays when they delete their account. A copy elsewhere
would break that, so the API shows no personal data of them. Tell people
before sending more about them than the forms say.

### Requests

`app/middleware/api_token_middleware.ts` is the only way in. Session, CSRF
protection, sign-in and Inertia are left out below `/api`
(`app/middleware/not_on_api.ts` in `start/kernel.ts`), so no cookie is read or
set there. Pages in turn only know the session, so a token opens none.
Errors are put into their format in `app/services/public_api/errors.ts`, which
the exception handler asks for everything below `/api`.

A token is `jobportal_`, twelve characters that find its row and forty that
prove it. The row has a SHA-256 of it, compared in constant time. The maker is
looked up at every request with `peopleOf`, so no code that removes somebody
from a company has to think of tokens. That also covers our own company, whose
owners are the admins.

New tokens and secrets are answered as JSON outside of Inertia, because page
props stay in the history of the browser and flash messages go into a cookie.

### Events

`recordApplicationEvent(type, ids, trx)` in `app/services/webhook_service.ts`
belongs into the transaction of the change. It writes one row per address to
`webhook_deliveries` and adds a job of the kind `webhook` for each. When a
company has no webhooks, that is one query.

- The jobs have a lane of their own, five at a time, so that slow receivers do
  not hold up emails. After a timeout the address is left alone for 50 seconds
  (`webhooks.held_until`): jobs in that time fail without a request, so one
  slow server cannot keep all five places.
- Every request goes through `safeFetch`, see
  [llm-usage.md](llm-usage.md#requests-to-addresses-from-strangers).
- When a delivery fails for good, its job is done: the log of the company says
  how it went, and `/admin/background` does not fill up with other people's
  servers. What the server said is neither stored nor shown.
- The audit log has the name of the server and not the whole address, because
  some have a password in them.
- `tidyWebhooks` runs with the scheduler: it deletes the log after thirty days,
  forgets old secrets, and sends erased applications again that have not
  arrived.

### Routes

Below `/api/v1`: see [Requests](#requests), and `GET /api/v1/cv-files/:id`
behind the signed link to a CV.

Below `/employer/api`, for owners. Those marked with * need a confirmed email
address and a company that is not suspended.

| Method | Path                                         | What                                  |
| ------ | -------------------------------------------- | ------------------------------------- |
| GET    | `/`                                          | Tokens and webhooks                   |
| POST   | `/tokens` *                                  | A new token, as JSON                  |
| DELETE | `/tokens/:id`                                | Revoke it                             |
| POST   | `/webhooks` *                                | A new webhook, its secret as JSON     |
| GET    | `/webhooks/:id`                              | Settings and log                      |
| PUT    | `/webhooks/:id` *                            | Address and events                    |
| DELETE | `/webhooks/:id`                              | Delete it with its log                |
| POST   | `/webhooks/:id/on` *, `/webhooks/:id/off`    | Switch it on or off                   |
| POST   | `/webhooks/:id/secret` *                     | A new secret, as JSON                 |
| POST   | `/webhooks/:id/test` *                       | Send a test                           |
| POST   | `/webhooks/:id/deliveries/:delivery/again` * | Send one again; with tests 60 an hour |

A company can have 20 tokens that work and 10 webhooks.

### Tables

- `api_tokens`: `company_id`, `created_by_id` (null when the account is gone),
  `name`, `handle`, `token_hash`, `scopes`, `expires_at`, `last_used_at` (to the
  minute), `revoked_at`.
- `webhooks`: `service` (`program` for all on this page; the others are
  [channels](slack-and-teams.md#tables)), `company_id`, `url`, `events`, `secret` and `old_secret`
  (encrypted with `APP_KEY`), `old_secret_until`, `failing_since`, `held_until`,
  `off_at`, `off_reason` (`owner` or `failing`).
- `webhook_deliveries`: `webhook_id`, `event_id` (the same for every address),
  `event_type`, `data` (ids), `state` (`waiting`, `delivered`, `failed`),
  `attempts`, `response_status`, `error`, `duration_ms`, `last_attempt_at`,
  `delivered_at`, `created_at`.
- `applications.fetchable`: whether the form said that it may be fetched.
