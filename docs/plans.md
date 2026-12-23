# Plans and billing for employers

A company can pay the site for a plan. A plan says how much of three things a
company may have: open adverts at a time, interviews a month, and searches in
the talent pool a month. There are no plans and no limits until
`BILLING_PROVIDER` is set.

This is about companies that pay the site. How companies pay contractors is
[payments.md](payments.md), and the two share nothing but the way to talk to
Stripe: other keys, another webhook, other tables, and nothing here is in the
ledger.

**The code for Stripe has never talked to Stripe.** It was written from the
documentation and tested against a local stand-in. Go through "Setting up
Stripe" in test mode first.

## Trying it out

Set `BILLING_PROVIDER=mock` in `.env`, restart, and run a worker
(`node ace background:work`). As `demo@example.com` open Company, Plan and
choose one. The test provider shows a page with a button for each thing that
can happen. "Change the plan or the card" opens the page for what comes later:
a payment that fails, a cancellation, a smaller plan, a deleted customer. Every
button sends an event through the same signed webhook as a real provider.

In production the mock refuses to start, because it gives plans away.
`BILLING_MOCK_IN_PRODUCTION=true` allows it for a demo.

## The plans

They are in `config/plans.ts`: a name, three limits, and the variable with the
price. `null` is no limit. **The numbers there are a careful start and nobody's
recommendation; set your own before you switch this on.** There are no amounts
of money in the settings: the page shows what the price at Stripe says, and
nothing when it cannot ask or the price is not a simple one.

- The free plan is for everybody without a subscription and is always there.
- Names and limits can change at any time and count at once. The key of a plan
  is stored with the companies that pay for it, so it has to stay.
- For a new price put the new id first and keep the old one after a comma:
  `price_new,price_old`. The first is sold; companies that pay the old one keep
  the plan. When an id is missing here, a company keeps the plan it had and an
  error is logged.
- A plan without a price is not offered, and goes on for those who have it.

## What counts

`allowance(companyId, what)` in `app/services/billing/allowance.ts` is the one
place that answers whether a company may do something, how much it uses, and
why not. No page and no controller looks at the name of a plan. The decision is
a pure function in `app/domain/plans.ts`. Whatever stores something asks inside
its transaction: the row of the company is locked until the end, so two clicks
cannot both take the last place.

| Limit        | What counts                                                                                                | Asked when                                                               |
| ------------ | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Open adverts | Published ones that have not run out, also those a moderator has hidden                                    | An advert is published or opened again                                   |
| Interviews   | Those sent out in this month, and interviews promised to people in the talent pool who have not answered   | An interview is sent, by a person or by an advert that does so by itself |
| Searches     | Different searches in the talent pool in this month. The same again, another page or another order is free | A search with a word or a filter. The plain list is no search            |

- Months are in UTC, like the budgets for language models.
- The first two are counted from the rows that are there, so no counter can be
  wrong. `llm_calls` does not help: it has calls and not interviews. Searches
  were stored nowhere, so `talent_search_uses` keeps one row for each, with a
  keyed hash that does not say what was searched for.
- When a candidate deletes their account, their interview does not count any
  more.
- The suggestions on the shortlist of an advert are no search.
- **The house company has no limits** and cannot buy a plan.

**At a limit nothing that runs is cut off.** After a smaller plan, a payment
that never came or a cancellation, open adverts stay open until they run out,
interviews that were sent out are finished and scored, and applicants stay
readable. Only something new is refused, with a sentence that says what to do.
An interview that was promised to somebody in the talent pool is kept, also when
the plan has become smaller since.

When an advert invites everybody who applies and the month is used up, the
application arrives as always without an interview, and the owners get one email
that month.

## Subscriptions

What Stripe answers when it is asked is the truth. An event only says whom to
ask about, so it does not matter whether it comes twice, late or in the wrong
order, and one that is lost is made up for: the scheduler asks about every
subscription once a day, and every half an hour while somebody is on their way
to pay or the time that is paid for is over. The page people come back to
changes nothing; it says that we are waiting until the event is there.

| Stripe says                      | What counts                                                 |
| -------------------------------- | ----------------------------------------------------------- |
| `trialing`, `active`             | The plan                                                    |
| `past_due`, `unpaid`             | The plan for 14 more days (`GRACE_DAYS`), then the free one |
| `paused`                         | The free plan until it goes on                              |
| `incomplete`                     | The free plan; the first payment is not certain yet         |
| `canceled`, `incomplete_expired` | The free plan                                               |

- The 14 days start when we first hear of the missing payment. The owners get
  an email. Paying brings the plan back at once.
- Cancelling is at the end of the time that is paid for when the portal is set
  up that way, see below. The page says until when.
- There is never a second subscription: a company with a plan is sent to the
  portal, and at most one page to pay on is open for a company.
- A customer deleted at Stripe has no plan. The next purchase makes a new one.
- A customer Stripe does not know is another matter: then the key belongs to
  another account. An error is logged and nobody loses a plan.
- A suspended company can open the portal, to cancel, and cannot buy.

### When the last person goes

When the last member of a company deletes their account or leaves, nobody could
cancel any more. So the subscription ends at once, a page to pay that is still
open is closed, and the customer is deleted at Stripe with the card. A job does
it and tries again; the scheduler finds what the job could not do. The app pays
nothing back. Deleting an account never waits for this.

**Switching `BILLING_PROVIDER` off ends no subscription.** End them at Stripe
first.

## Setting up Stripe

1. Make a product with a recurring price for each plan. A flat price per month
   or year, not metered.
2. Make a restricted key that may write Customers, Subscriptions, Checkout
   Sessions and Customer portal, and read Prices. It must not be the key for
   payments; the app does not start with the same one.
3. Add an event destination for `https://your-site/webhooks/billing/stripe` with
   the API version `2026-12-16.endive` and these events:
   `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `customer.subscription.paused`,
   `customer.subscription.resumed`, `customer.deleted`,
   `checkout.session.completed`, `checkout.session.expired`, `invoice.paid`,
   `invoice.payment_failed`.
4. In the settings of the customer portal allow changing the card, seeing
   invoices, cancelling **at the end of the period**, and switching between the
   prices of your plans.
5. Under "Manage failed payments" let Stripe try for two weeks or longer and
   then cancel the subscription. If it gives up earlier and cancels, the plan
   ends earlier than the 14 days here.
6. Set the variables, restart the app and the worker, and buy, change, fail and
   cancel a plan in test mode with Stripe's test cards.

| Variable                        |                                                                     |
| ------------------------------- | ------------------------------------------------------------------- |
| `BILLING_PROVIDER`              | `stripe`, `mock`, or empty: no plans and no limits                  |
| `STRIPE_BILLING_SECRET_KEY`     | A restricted or secret key, `rk_` or `sk_`, other than for payments |
| `STRIPE_BILLING_WEBHOOK_SECRET` | Of the destination for `/webhooks/billing/stripe`                   |
| `STRIPE_BILLING_PRICE_STANDARD` | Id of the price of the plan `standard`; older ids after a comma     |
| `STRIPE_BILLING_PRICE_PLUS`     | The same for `plus`                                                 |
| `BILLING_MOCK_IN_PRODUCTION`    | `true` allows the mock there                                        |

Another plan needs an entry in `config/plans.ts`, its variable in
`start/env.ts`, and in `docker-compose.yml` for both containers.

## Routes

| Route                              | Who    | What                                         |
| ---------------------------------- | ------ | -------------------------------------------- |
| `GET /employer/billing`            | owners | The plan, what is used, and the other plans  |
| `POST /employer/billing/checkout`  | owners | `plan`: goes to the page to pay on           |
| `POST /employer/billing/portal`    | owners | Goes to the portal of the provider           |
| `POST /webhooks/billing/:provider` | Stripe | Signed; stores the event and queues a job    |
| `GET`, `POST /billing/mock/...`    | owners | Pages of the test provider, only with `mock` |

All of them answer 404 while there is no provider. The two that ask Stripe are
limited to 30 an hour for a company.

## Tables

| Table                     | What                                                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `billing_accounts`        | A company as a customer: its number at the provider, the status, the plan, until when, and the page to pay on that is open |
| `billing_events`          | Numbers of events, so none counts twice. Kept for 90 days                                                                  |
| `talent_search_uses`      | Different searches of a month, as a keyed hash. Kept for about two months                                                  |
| `interview_limit_notices` | That the owners were told this month that interviews are held back                                                         |
| `billing_mock_objects`    | The memory of the mock                                                                                                     |

`billing_accounts` has a row per provider and mode, so a plan bought in test
mode is none in live mode. Stripe learns the name of the company and a random
number from us. The email address for bills and the card are entered there.

## Left out

- Tax. Stripe Tax and tax numbers are not switched on by the app; prices show
  "tax may be added" when the price at Stripe says so.
- Changing the plan on our own page. The portal does it, with the sums.
- An overview of plans for admins; Stripe has one.
- Giving money back when the last person goes.
