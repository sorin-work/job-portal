# Architecture

One AdonisJS 6 application serves both the HTML and the data. Pages are
React components rendered by Inertia.js: the first request gets an HTML
page with the page's props embedded, later navigation fetches the props as
JSON and swaps the component. There is no separate API for the web UI.

```
browser ── HTTP ──> AdonisJS (routes, middleware, controllers)
                       │   Lucid models ──> PostgreSQL
                       │   mail ──> SMTP (mailpit in development)
                       └── Inertia ──> React pages in inertia/pages
```

## Where code lives

| Path              | What                                                  |
| ----------------- | ----------------------------------------------------- |
| `start/routes.ts` | Every route, grouped by area and middleware           |
| `app/controllers` | Thin controllers: validate, load, authorise, render   |
| `app/domain`      | Pure functions without framework imports, unit tested |
| `app/services`    | Code that needs the database or the framework         |
| `app/models`      | Lucid models                                          |
| `app/validators`  | VineJS schemas                                        |
| `app/middleware`  | Auth, email verification, employer area               |
| `inertia/pages`   | One React component per page                          |
| `resources/views` | The HTML shell and the email templates (Edge)         |

The React pages import labels and small helpers from `app/domain` through
the `@domain` alias, so the browser and the server use the same lists.

## Requests in the employer area

`EmployerMiddleware` loads the signed-in user's membership and company and
puts them on the context. Controllers below `/employer` look everything up
through `ctx.company`, so a record of another company is not found (404)
rather than refused.

## SEO

Job and company pages get their title, description, canonical link and
robots tag rendered into the HTML by the Edge layout, from the `meta` view
prop the controllers pass to `inertia.render`. Open adverts also carry
schema.org `JobPosting` data. `/sitemap.xml` lists open adverts and their
companies. The React app itself is rendered in the browser.

## Applications

A candidate applies from `/jobs/<ref>/apply`. The application keeps a copy
of what the employer receives: name, email, phone, headline, skills,
experience and education as they were, the cover letter, the screening
answers, the work preferences and its own copy of the CV file. Editing the profile later changes none of it.

The stages and the moves between them are in `app/domain/pipeline.ts`.
`moveApplication` in `app/services/pipeline_service.ts` locks the row,
checks the move, writes the history entry and queues the candidate email for
interviews, offers and decisions. Candidates see their own history without
the internal "reviewing" step, and never see notes or ratings.

## Files

CVs are stored under `STORAGE_PATH` (`./storage` by default, a volume in
Docker) with names the app makes up. The only way to read one is
`/files/cv/<kind>/<id>`, which needs a signed link that is valid for ten
minutes and a signed-in user who may see the file: the candidate, or a
member of the company the application or the shared contact went to.

## Rate limits

`start/limiter.ts` defines the limits, backed by the `rate_limits` table
(`LIMITER_STORE=database`; the tests use memory):

| What                    | Limit                       | Key          |
| ----------------------- | --------------------------- | ------------ |
| Sign in                 | 10 in 15 minutes, then 15 m | IP and email |
| Reset and resend emails | 5 an hour                   | IP           |
| Applying                | 20 a day                    | account      |
| Reporting an advert     | 10 an hour                  | account      |
| Identity check, start   | 5 a day                     | account      |
| Identity check, result  | 30 an hour                  | account      |
| Drafts and checks by AI | 20 an hour                  | company      |
| Interview questions     | 60 requests in 10 minutes   | account      |
| Trial runs              | 100 questions an hour       | account      |
| Reading a CV            | 10 a day                    | account      |
| Opening talent profiles | 200 a day                   | company      |
| Scoring an interview    | 30 an hour                  | account      |

Inertia form posts that hit a limit go back to the form with the message;
other requests get a plain 429 with `Retry-After`.

## Security

- **CSRF**: shield checks a token on every POST, PUT and DELETE. Inertia
  sends it from the `XSRF-TOKEN` cookie; the small `postJson` helper does
  the same. The one exception is `/webhooks/identity/:provider`, which
  checks the provider's signature over the raw body instead.
- **Cookies**: the session cookie is `HttpOnly`, `SameSite=Lax` and
  `Secure` in production (`COOKIE_SECURE=false` only for plain http such as
  the local compose setup).
- **Headers**: a content security policy in production (scripts from the
  site itself with a nonce, no frames, forms only to the site), HSTS,
  `X-Frame-Options: DENY`, `nosniff`, and `X-Robots-Tag: noindex` on the
  employer and admin areas.
- **Authorisation**: candidates, employers and admins each have their own
  middleware. Employer controllers find every record through
  `ctx.company`, so ids of another company are a 404. Admin routes answer
  404 to everyone else.
- **Markdown**: descriptions are rendered and sanitised on save; the page
  shows the stored HTML only.
- **Uploads**: PDF only, 5 MB, checked by the first bytes, stored under
  names the app makes up, served as attachments behind signed links. They
  are parsed only in a process of its own with limits on time and memory, see
  [cv-import.md](cv-import.md).

## Language models

`completeText` and `completeJson` in `app/services/llm` are the only way to
ask a model. Which one answers is set per purpose on `/admin/llm`; features
check `llmAvailable(purpose)` and hide themselves without one. The rules for
prompts, errors and tests are in [llm.md](llm.md).

## Interviews

The turn logic is pure and in `app/domain/interview.ts`; the model only
writes questions and says whether an answer was vague. An answer is stored in
one request and the next question asked for in another, without a lock or a
transaction while the model works. See [interviews.md](interviews.md), and
[scorecards.md](scorecards.md) for what a model may suggest about the answers.

## Audit log

`audit(ctx, action, ...)` in `app/services/audit.ts` adds a row to
`audit_logs` for employer and admin actions. The actions are listed in
`app/domain/audit.ts`. Rows hold ids and short labels; note text, cover
letters and CVs never go in. A failed write is logged and does not undo the
action. Companies read their own rows on `/employer/activity`, admins all
rows on `/admin/audit`.

## Deleting an account

`deleteAccount` in `app/services/account_deletion.ts` runs in one
transaction and removes CV files after it commits. See
[data-model.md](data-model.md#deleting-an-account) for what is kept.
