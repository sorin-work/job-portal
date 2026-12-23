# Offers

A company writes an offer for an applicant: role, pay, hours, dates and a
text. The candidate reads it on a page and accepts or declines it there. Who
agrees in another way moves the applicant to "Hired" as before; nobody has to
use this.

With the demo data, `mira.ionescu@example.com` has an offer to answer from
_Harbour Analytics_, whose owner is `demo@example.com`.

## The terms

| Column                                    | What                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| `role`                                    | Up to 140 characters, the title of the advert to begin with              |
| `kind`                                    | `employee` or `contractor`                                               |
| `pay_cents`, `pay_currency`, `pay_period` | Hundredths of the currency per `year`, `month` or `hour`: 4250 is €42.50 |
| `hours_per_week`                          | Agreed hours of an employee; the most a contractor works. Half hours too |
| `start_date`, `end_date`                  | Calendar dates. No `end_date` is open-ended                              |
| `valid_until`                             | The last day to accept, 90 days ahead at most and not after `start_date` |

"Until 5 January" holds until that day is over everywhere on earth, which is
12:00 UTC on the 6th (`expiryOf` in `app/domain/offer.ts`). So nobody loses an
evening to a time zone they were not told about.

## The text

Markdown with placeholders from a fixed list (`OFFER_PLACEHOLDERS`):
`{{candidate}}`, `{{company}}`, `{{sender}}`, `{{role}}`, `{{kind}}`, `{{pay}}`,
`{{hours}}`, `{{start_date}}`, `{{end_date}}`, `{{valid_until}}`, `{{today}}`.
A text with any other is refused. This is not Edge and there are no
conditions or loops: `renderMarkdown` renders and sanitises the text as for
adverts, and `fillPlaceholders` puts the values into the result, escaped, and
never into a tag. A candidate called `**<b>{{pay}}**` is shown by that name.

A company keeps up to ten templates on `/employer/offer-templates`. Owners
change them, everybody in the team uses them. An offer has a copy of the text.
Without a template there is an example for employees and one for contractors;
their gaps ("[fill in: place of work]") have to be filled in before an offer
can be sent.

We do not check whether an offer is lawful or complete. The form says so.

## From draft to answer

| Status       | Meaning                                                                               |
| ------------ | ------------------------------------------------------------------------------------- |
| `draft`      | One per application, seen by the team only. Saving changes it                         |
| `sent`       | Can be answered, unless `expires_at` is over or the advert is on hold                 |
| `accepted`   | The candidate said yes                                                                |
| `declined`   | The candidate said no, perhaps with a reason                                          |
| `withdrawn`  | Taken back; `withdrawn_because` is `company`, `replaced`, `rejected` or `application` |
| `expired`    | Nobody answered in time                                                               |
| `called_off` | It was accepted, and the company noted that it does not hold any more                 |

**Who does what.** Everybody who decides about an applicant can write a
draft and read offers, so interviewers cannot. Only owners send, withdraw and call off: an offer binds the company, and owners
are the ones who already decide who may act for it. A company that wants more
people to send makes them owners.

**A sent offer is never edited.** Changing it means writing another one, which
gets the next `version`. Until that is sent, the old one stays open. Sending it
withdraws the old one in the same commit, so there are never two to choose
from, or none.

**What is sent is what was read.** The preview has a hash of everything in it.
Sending needs that hash, and is refused if a colleague changed the draft in the
meantime. Accepting needs the hash of the offer on the screen, and each version
has its own address, so a tab that was left open accepts nothing else.

**One lock.** Sending, answering, withdrawing, moving the application,
withdrawing it and deleting the account all lock the row of the application
first. Of two things at the same moment one wins, and the other person is told
what happened. A second click changes nothing and sends no second email.

**The stages.** Sending moves the application to "Offer", without the general
email of that stage. While an offer is out, the application stays there:

| Offer    | To "Hired"            | To "Rejected"                | Back to an earlier stage |
| -------- | --------------------- | ---------------------------- | ------------------------ |
| none     | yes, from "Offer"     | yes                          | yes                      |
| open     | no, withdraw it first | yes, the offer is withdrawn  | no, withdraw it first    |
| accepted | yes, by a click       | no, call the offer off first | no                       |

An offer that was declined, withdrawn or ran out counts as none. Rejecting is
refused after a yes, because the person who clicks may not have seen it yet.

**Calling off** is for when the two settled on something else, for example
another first day, or the candidate does not come. It is a note and ends no
contract; both pages and the email say so. It is not possible after "Hired".

**Withdrawing the application** ends an open offer. An accepted one stays, and
the page tells the candidate that this click undoes no agreement.

**Closed and hidden adverts.** An advert that is closed or has run out changes
nothing. While a moderator hides the advert or suspends the company, nothing
can be sent or accepted. Declining is possible, and the time runs on.

The candidate gets an email when an offer is sent, once about two days before
it ends (not if it was open for three days or less), when it is withdrawn or
called off, and after accepting. The team gets one when it is accepted, declined
or runs out, under the topic "applications". None of them contains the terms.

## Accepting

The candidate ticks "I have read this offer and I accept it as it is shown
here." and types their name. The address of the account has to be confirmed.
That is a **simple electronic acceptance**, not an advanced or qualified
electronic signature in the sense of eIDAS, and the pages say so. It is enough
for many offers. Some contracts need more, for example fixed-term employment in
Germany, which needs paper or a qualified signature.

What is kept:

- `record`: the names, the terms, the filled-in text as HTML and the sentence
  next to the tick, as JSON. It is written once and never made again, so later
  changes of a name, a template or the renderer do not reach it.
- `record_hash`: the SHA-256 of `record`. Both sides can download the record and
  check it with `sha256sum`. It shows that a file is the one that was accepted
  as long as somebody kept the hash. It does not protect against whoever runs
  the database, who could change both.
- `accepted_at` and `signed_name`, as typed. We do not compare the name with the
  one of the account; both are shown.

No IP address and no browser are kept: they prove little and are personal data.

An accepted offer has a page to print for both sides.

## Outside signing providers

`SigningProvider` in `app/services/signing/provider.ts` is the interface for a
service that signs. **None is built in.** There is only a mock for
development, which stands in for the page, the webhook and its signature:

```bash
SIGNING_PROVIDER=mock npm run dev
```

It refuses to start in production, because nobody signs anything there. That is
why the compose file, which runs in production mode, does not pass the variable.

An offer keeps the way it was sent with (`signing`), so switching a provider on
or off changes no offer that is out. The flow:

1. "Go to ..." creates a session with the document, its hash, the candidate's
   name and address, and the moment the offer ends. A second click gets the same one.
2. The provider calls `POST /webhooks/signing/<name>`. The signature over the
   raw body is checked; then the provider is asked for the state, so nothing in
   the event has to be believed.
3. A signature becomes a yes only through `acceptOffer`, with the same lock and
   the same rules as a typed name. One for another document is refused. One that
   comes after the offer ended is marked `late` and counts for nothing.

If the webhook is lost, the return page asks, and so does the scheduler. It also
ends the sessions of offers that are over.

To add a provider: a class in `app/services/signing/<name>.ts`, one line in
`PROVIDERS` in `registry.ts`, and its keys in `start/env.ts`, `.env.example` and
`docker-compose.yml`. Think about two things first. What it keeps after an
account is deleted: unfinished sessions are cancelled once, without another try
if it is down. And where the signed file goes: there is no place for one here yet.

## Deleting an account

An offer that was accepted is an agreement between two sides, and the company
may have to prove it. So it stays when the candidate deletes their account, with
the name, terms, text, time and hash, also if it was called off later. The page
to delete the account says so, and the candidate can print it first. Ten years
after that the scheduler deletes it (`OFFER_KEEP_YEARS`). How long is right
depends on the country; whoever runs a site should ask somebody who knows.

All other offers go with the account, with the reasons for declining. When an
employer deletes their account, the offers they sent keep their name.

## Tables

- `offer_templates`: `company_id`, `name`, `body`.
- `offers`: `application_id`, `version` (null for a draft, unique per
  application), `status`, the terms above, `body` with its placeholders,
  `created_by_id`, `sent_by_id`, `record`, `record_hash`, `signing` (`typed` or a
  provider), `sent_at`, `expires_at`, `reminded_at`, `accepted_at`,
  `signed_name`, `ended_at`, `withdrawn_because`, `decline_reason`. Partial
  unique indexes allow one draft and one of `sent` and `accepted` per
  application; checks tie the status to what has to be filled in.
- `offer_signings`: `offer_id` (unique), `provider`, `reference`, `session_id`,
  `status` (`pending`, `signed`, `refused`, `late`). Only for outside providers.

`acceptedOfferOf(applicationId)` in `app/services/offer_service.ts` finds the
offer that holds. It can be null for a hired applicant.

## Routes

| Method and path                             | Who       | What                                               |
| ------------------------------------------- | --------- | -------------------------------------------------- |
| GET, PUT `/employer/applications/:id/offer` | team      | The form; saves the draft                          |
| GET `/employer/offers/:id`                  | team      | Preview of a draft, or what was sent               |
| DELETE `/employer/offers/:id`               | team      | Deletes a draft                                    |
| POST `/employer/offers/:id/send`            | owners    | `hash` of the preview                              |
| POST `/employer/offers/:id/withdraw`        | owners    | Takes an open offer back                           |
| POST `/employer/offers/:id/call-off`        | owners    | Notes that an accepted one does not hold           |
| GET `/employer/offers/:id/print`            | team      | An accepted offer on paper                         |
| GET `/employer/offers/:id/record`           | team      | The record as a file                               |
| `/employer/offer-templates`, `/:id`         | team      | GET the list; POST, PUT, DELETE for owners         |
| GET `/offers/:id`                           | candidate | The offer; a draft is a 404                        |
| POST `/offers/:id/accept`                   | candidate | `agree`, `name`, `hash`; needs a confirmed address |
| POST `/offers/:id/decline`                  | candidate | `reason`, optional                                 |
| GET `/offers/:id/print`, `/record`          | candidate | As for the team                                    |
| POST `/offers/:id/sign`, GET `/signed`      | candidate | To the provider and back                           |
| GET, POST `/signing/mock/:session`          | candidate | The page of the test provider                      |
| POST `/webhooks/signing/:provider`          | provider  | Signed events, no CSRF token                       |

Sending, withdrawing and calling off are limited to 40 an hour together, and
going to a provider to 30 an hour, per account.

## What it does not do

- Counter-offers and questions about an offer: people talk to each other.
- Approval by a second person before sending.
- A PDF made by us; the browser prints one.
- Files attached to an offer.
