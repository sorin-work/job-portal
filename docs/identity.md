# Identity checks

A candidate can have an outside provider check an identity document and a
photo of their face. Companies they apply to then see "Identity verified"
with the month. Checks are optional for candidates, an advert can ask for
one but never require it, and without `IDENTITY_PROVIDER` nothing about
them shows anywhere.

## Trying it out

Set `IDENTITY_PROVIDER=mock` in `.env` and restart. Sign in as a candidate,
open the profile and press "Verify my identity": the test provider shows a
page with a button per outcome and sends the result through the same signed
webhook a real provider uses. With the demo data, the applicants of
_Senior Backend Engineer (TypeScript)_ show both kinds of badge.

The compose file runs with `NODE_ENV=production`, where the test provider
refuses to start, because it confirms anyone. For a demo:

```bash
IDENTITY_PROVIDER=mock IDENTITY_MOCK_IN_PRODUCTION=true docker compose up --build
```

## What is stored, and what is not

We keep who was checked, by which provider, when, how it ended, a reason
code from a short list of our own, and how the name on the document
compares with the profile name. The document, the photos, the date of
birth, the document number and the name on the document never reach our
database or our logs. The name passes through memory once, for the
comparison in `compareNames` (`app/domain/identity.ts`).

Who sees what:

- The candidate sees everything, including why a check failed.
- A company sees the badge on applications it received: the month, and
  whether the names are the same. It does not learn of failed or unfinished
  checks. Where its advert asks for a check and there is none, the
  application says "Not verified so far".
- An application keeps the name it was sent with. If that is not the
  profile's name any more, the badge says that the names differ, whatever
  the comparison with today's profile said.
- A candidate can put the month on a [page to share](shared-profile.md). It is
  there only while the names are the same; "names differ" never is.

Limits worth knowing: the badge says that the holder of the account had a
document in this name and a face that fits it, on that day. It does not
prove who sits in a later interview, and one person can verify several
accounts, because we keep nothing that would let us notice.

## How a check runs

1. `POST /profile/identity` stores a row and creates a session at the
   provider, or continues the unfinished one. The answer makes the browser
   leave for the provider's page (an Inertia "external location", so the
   content security policy needs no exception).
2. The provider sends the browser back to `/profile/identity/return`. That
   address proves nothing; it makes the app ask the provider.
3. The provider calls `POST /webhooks/identity/<provider>`. The signature is
   checked over the raw body and may be five minutes old at most. The new
   status is written and the request is answered; only then does the app ask
   the provider for the name and compare it.

Events may arrive twice and in any order. `nextIdentityStatus` in
`app/domain/identity.ts` has the rules: verified is final, and where the
order cannot be told from the event, the provider is asked. So nothing has
to remember which events were seen.

If a webhook is lost or the provider is down in step 3, the scheduler asks
again (`identity:refresh`) for a week, and the candidate has a button.

`name_match` in the database:

| Value      | Meaning                                               | Badge                      |
| ---------- | ----------------------------------------------------- | -------------------------- |
| null       | Not compared yet                                      | none                       |
| `matches`  | The same name                                         | verified                   |
| `differs`  | Another name                                          | verified, "names differ"   |
| `outdated` | The profile name changed afterwards                   | none, until compared again |
| `unknown`  | The provider gave no name, for example after deletion | none                       |

"Compare the name again" reads the name from the provider once more, so
correcting a nickname needs no second check.

Deleting an account deletes the rows and puts the provider's sessions into
`identity_redactions`. The provider is asked right after, without holding up
the deletion, and again by the scheduler, hourly at first and then about once a day, until it
agrees. After switching to another provider, keep the old one's keys set
until that table is empty.

## Setting up Stripe

Written from Stripe's documentation as of December 2026. The adapter was
tested against a local server with payloads shaped like the documented ones
and has not run against Stripe itself: go through it once in a sandbox
before switching it on.

1. Activate [Stripe Identity](https://dashboard.stripe.com/identity) in the
   dashboard. Checks cost money; look at the price per verification first.
2. Take an API key. A secret key is enough: Stripe lets it read the verified
   name. A restricted key is better. It has to create, read and redact
   verification sessions and read "Identity Verification Results" (the
   documentation names only the latter; try the key in a sandbox). Do not
   give it the "Detailed Verification Results" permissions, which are for
   dates of birth, document numbers and photos.
3. In Workbench, under Webhooks, add a destination for events of your
   account with the address `https://<your site>/webhooks/identity/stripe`,
   API version `2026-12-16.endive`, and these events:
   - `identity.verification_session.processing`
   - `identity.verification_session.verified`
   - `identity.verification_session.requires_input`
   - `identity.verification_session.canceled`
4. Set the variables for the app and the scheduler and restart both:

   ```bash
   IDENTITY_PROVIDER=stripe
   STRIPE_SECRET_KEY=rk_live_...
   STRIPE_IDENTITY_WEBHOOK_SECRET=whsec_...   # the signing secret of the destination
   ```

   `APP_URL` has to be the public address, since Stripe sends people back
   to it.

The server clock must be right (NTP): signatures more than five minutes off
are refused. For a local try, `stripe listen --forward-to
localhost:3333/webhooks/identity/stripe` prints a signing secret to use.
While a signing secret is being rolled Stripe signs with both, so change the
variable at any time within that period.

The operator of a site also needs a privacy notice of their own that names
Stripe, and may have to offer another way to people who do not want their
face checked; ask someone who knows the law where you are.

## Setting up Persona

Written from [Persona's documentation](https://docs.withpersona.com) for API
version 2026-09-29. Like the Stripe adapter it was tested against a local
server only: go through it once in the sandbox before switching it on. The
sandbox checks nobody, it lets you choose the outcome, so never use its key
on a site with real people.

1. Make an inquiry template that asks for a government ID and a selfie. The
   name we compare comes from the ID check; without a passed one there is no
   badge, whatever the inquiry says.
2. Add a workflow that approves an inquiry when its checks passed and
   declines it otherwise. "Completed" at Persona means that the person
   reached the last screen, so it shows as "being checked" here until the
   inquiry is approved. Only if your template lets nobody reach that screen
   without passing, set `PERSONA_COMPLETED_IS_VERIFIED=true` and skip the
   workflow.
3. Allow the domain of your site for redirects in the template's settings.
4. Add a webhook for `https://<your site>/webhooks/identity/persona`, API
   version 2026-09-29, with the events `inquiry.completed`,
   `inquiry.approved`, `inquiry.declined`, `inquiry.marked-for-review`,
   `inquiry.failed` and `inquiry.expired`. We read the event name and the
   inquiry's id only, so put everything else on its attribute blocklist,
   above all `fields`, and leave related objects out.
5. Set the variables for the app and the scheduler and restart both:

   ```bash
   IDENTITY_PROVIDER=persona
   PERSONA_API_KEY=...          # create, read and redact inquiries
   PERSONA_TEMPLATE_ID=itmpl_...
   PERSONA_WEBHOOK_SECRET=...   # of the webhook above
   ```

Differences to Stripe:

- An inquiry that failed or was declined is over, so "Try again" starts a
  new one, which may cost again. An unfinished one is continued with a new
  link; it expires after 24 hours unless the template says otherwise.
- Persona gives no reason we could pass on, so the candidate reads the
  general one.
- Persona adds what the person entered to the address it sends the browser
  back to. The app ignores it and redirects at once, but a proxy in front of
  it may log addresses: leave the query of `/profile/identity/return` out
  there.
- By default Persona makes an account per person that outlives the inquiry.
  We switch that off, so that deleting the inquiry deletes everything.

## Adding a provider

1. Write `app/services/identity/<name>.ts` with a class that implements
   `IdentityProvider` from `provider.ts`: `createSession`, `readSession`,
   `parseWebhook` and `redactSession`. The comments there are the contract.
   Map the provider's error codes to the reasons in `app/domain/identity.ts`.
   `resumeSession` is only for providers that make a new link on request.
   `checkSignature` in `signature.ts` does the `t=...,v1=...` scheme, which
   several providers use.
2. Add one line to `PROVIDERS` in `app/services/identity/registry.ts`.

Its keys go into `start/env.ts`, `.env.example` and `docker-compose.yml`.
Pages, routes, storage and the scheduler need no change. The webhook address
is `/webhooks/identity/<name>`.

Code that wants to show the badge calls `identityBadgeFor(userId)` from
`verification_service.ts`, and passes the name it shows as the second
argument when that is not the live profile name.
