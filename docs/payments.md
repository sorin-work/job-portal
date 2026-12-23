# Invoices, payments and payouts

Approved weeks of contractors (docs/contractors.md) become invoices. A
company pays them outside the site and says so, or, where the site has a
payment provider, through it: the money comes in, and the contractor's share
goes to their account at the provider, which sends it to their bank.

**The code for Stripe has never talked to Stripe.** It was written from the
documentation and tested against a local stand-in. Read
"Before real money moves" below and go through it in test mode first.

## Trying it out

Nothing has to be set up for invoices. With the demo data, sign in as
`candidate@example.com` and open Work, Invoices: one is paid, and one
approved week waits.

For payments set `PAYMENTS_PROVIDER=mock` and `IDENTITY_PROVIDER=mock` in
`.env`, restart, and run a worker (`node ace background:work`). As the
candidate confirm your identity on the profile and set up payouts; as
`demo@example.com` pay the invoice. The test provider shows a page with a
button for each thing that can happen, also for what comes days later: open
the same address again for a refund or a dispute. Every button sends an event
through the same signed webhook as a real provider.

In production the mock refuses to start, because it marks invoices as paid.
`PAYMENTS_MOCK_IN_PRODUCTION=true` allows it for a demo.

## Settings

| Variable                         |                                                                                                                                        |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `PAYMENTS_PROVIDER`              | `stripe`, `mock`, or empty: invoices are paid outside the site                                                                         |
| `STRIPE_PAYMENTS_SECRET_KEY`     | A secret or restricted key, `sk_` or `rk_`                                                                                             |
| `STRIPE_PAYMENTS_WEBHOOK_SECRET` | Of the event destination for payments, refunds, disputes and transfers                                                                 |
| `STRIPE_ACCOUNTS_WEBHOOK_SECRET` | Of the destination for accounts of contractors; without it the app asks when they come back, and now and then while Stripe checks them |
| `PAYMENTS_CURRENCIES`            | Those the Stripe account keeps a balance in, like `EUR,GBP`                                                                            |
| `PLATFORM_FEE_PERCENT`           | 0 to 50, two decimals at most. Empty is 0                                                                                              |

`PAYMENTS_PROVIDER` needs `IDENTITY_PROVIDER`, because only people with a
confirmed identity are paid out. The app does not start when the settings do
not fit together, and in particular when one key is live and the other one a
test key.

## Invoices

- Either side makes one, for all approved weeks and corrections of an
  engagement that are on none yet. Corrections can take money off; if the sum
  is not above zero, they wait for the next week.
- The amounts are those of the approval and are not rounded again. The fee is
  a line of its own on top: the company pays it, and the contractor gets what
  was approved. Both see it. `divideRounded` in `app/domain/money.ts` is the
  only place that rounds.
- Numbers are per company, without gaps: `C12-0007`. The counter is a row
  that stays locked until the invoice is there.
- Name and billing details are copied when it is issued. After that nothing
  on an invoice changes; a trigger in the database refuses it. Mistakes are
  taken back with a credit note over the whole sum, with the next number, and
  then the weeks are free for a new invoice.
- Owners and recruiters may issue invoices. Only owners pay, mark as paid, and
  take back, and nobody does that for their own work.
- **The site calculates no tax** and says so on every invoice. Whether these
  papers are enough for the tax office of the two parties is for them to find
  out; the free text below the name is meant for tax numbers.
- "Paid outside" is what the company says. The contractor gets an email.

Invoices made while a test key or the mock is in use are marked as tests, are
called `TEST-C12-0001`, and have a series of their own. They can never be
paid with real money, and a week on one of them can still go on a real one.

## The ledger

Double entry, one transaction per thing that happened, amounts as whole
hundredths, above zero for a debit. It is only ever added to: triggers refuse
UPDATE, DELETE and TRUNCATE, and a transaction that does not add up to zero
cannot be committed. It names nobody.

| What happened                  | Debit                                 | Credit                                     |
| ------------------------------ | ------------------------------------- | ------------------------------------------ |
| Invoice issued                 | `company_owes` total                  | `contractor_due` share, `platform_fee` fee |
| Paid at the provider           | `provider`                            | `company_owes`                             |
| Payout sent                    | `contractor_due`                      | `provider`                                 |
| Paid outside                   | `contractor_due` share, `outside` fee | `company_owes` total                       |
| Dispute opened                 | `disputed`                            | `provider`                                 |
| Refund, or dispute lost        | `company_owes`                        | `provider` (or `disputed`)                 |
| Money that fits no invoice     | `provider`                            | `unmatched`                                |
| Credit note, payout taken back | the opposite                          | the opposite                               |

`node ace ledger:check` checks that every transaction adds up, and that for
every invoice the ledger says the same as the invoice, its payments and its
payouts. It changes nothing and ends with code 1 when something is wrong. The
page Money for admins shows the same, and the scheduler writes it into the log.

What Stripe charges is not in the ledger. It is taken from the balance of
the site's Stripe account, so `provider` is higher than that balance by
Stripe's fees. The operator pays them, and the platform fee is there for that.

## How a payment runs

1. An owner presses Pay. One row per attempt is stored with a random
   reference before the provider hears of it. The reference is the
   idempotency key, and a retry sends the same data with the same key, also
   after a crash. The database allows one attempt at a time per invoice, so a
   second person gets the page of the first.
2. The browser goes to the provider. We send the number and the sum of the
   invoice and nothing else.
3. Coming back proves nothing. It makes the app ask the provider, like an
   event does.
4. Events arrive at `POST /webhooks/payments/<provider>`. The signature is
   checked over the raw body. The event is stored under its number together
   with a job, in one transaction, and then answered. An event that comes
   twice is stored once.
5. The job asks the provider for the payment as it is now, with its refunds
   and disputes, and writes down the difference. So the order of events does
   not matter, and one that comes before the answer to our own call finds its
   payment by the reference.
6. If the sum and the currency are exactly right, and the invoice is still
   open, it is paid, and the payout is created in the same transaction.

The scheduler asks about what no event has settled, and tries again what a
job has given up.

## How a payout runs

It needs an identity that is verified under the name of today's profile, and
an account at the provider that is ready. A company cannot start to pay before
both are there. If one goes away later, the payout waits and the contractor
gets an email.

Right before the transfer the payment is read once more, so a refund we have
not heard of stops it. The payout is marked as `sending` before the provider
is asked. If the answer is lost, the transfer is looked for by its reference
before it is asked for again, with the same key. Only a clear refusal allows a
new key, and only by an admin.

## When something goes wrong

A refund, a dispute, a wrong sum, a second payment, or a transfer that was
taken back **holds** the invoice: no payout leaves, the company can do nothing
with it, and every admin gets an email. The site writes down what happened and
does not decide who bears the loss.

On the page Money an admin sees the numbers under which Stripe has it all.
Settle it there, and then press "It is sorted out". That works when all of the
money is there (the payout goes on), or all of it is back with the company and
the contractor has none of it (the invoice is open again). Anything in between
stays held.

- **Refunded or lost after the payout**: the site's Stripe account is short of
  the contractor's share. Either take the transfer back at Stripe, which works
  while the contractor's balance there has the money, or bear it. In that case
  the invoice stays held and the ledger keeps saying who owes what.
- **A bank debit that fails** days later: nothing was paid out, the invoice is
  open, and the company gets an email.
- **Chargeback fees** of the bank are not in the ledger either.

## Setting up Stripe

The app uses Connect with "separate charges and transfers": the company pays
your platform, and your platform sends the contractor their share. You are the
merchant towards the company, and refunds, disputes and Stripe's fees are
yours. Whether you may do that, holding other people's money for a moment, is
a legal question to answer before you start.

1. Activate Connect. The app makes accounts with the Accounts v2 API that can
   only receive transfers and have the Express dashboard.
2. Add a bank account for each currency in `PAYMENTS_CURRENCIES`. A transfer
   has to be in the currency in which the payment was settled, so a currency
   that Stripe converts for you does not work. Turn off adaptive pricing; the
   app turns it off for each payment as well.
3. Make a restricted key that may write Checkout Sessions, Transfers, Accounts
   and Account Links, and read PaymentIntents, Charges, Refunds and Disputes.
4. Add an event destination for "Your account" with the snapshot events
   `checkout.session.*`, `charge.refunded`, `refund.*`, `charge.dispute.*` and
   `transfer.*`, to `https://<your site>/webhooks/payments/stripe`.
5. Add a second destination to the same address, with the thin events
   `v2.core.account[configuration.recipient].capability_status_updated`,
   `v2.core.account[requirements].updated` and `v2.core.account.closed`. It has
   a signing secret of its own.

The API version is pinned in `app/services/payments/stripe.ts`. Transfers only
reach countries that your own country's Stripe account may send to.

## Before real money moves

Never done so far. With a test key, a test key for identity checks, and the
Stripe CLI or a public address for the webhooks:

1. Set up payouts as a contractor. Does the account get made, does the page
   ask what you expect, does it become "ready" here by itself, and does the
   link to the dashboard work?
2. Pay with the card 4242 4242 4242 4242. Is the invoice paid without coming
   back to the site, and is there exactly one transfer with the right sum?
3. Pay with a test bank debit that succeeds and with one that fails.
4. Send events again from Stripe's dashboard. Nothing may change.
5. Refund a payment, and pay with the card 4000 0000 0000 0259, which is
   disputed. Is the invoice held, and what does the page Money say?
6. Take a transfer back at Stripe.
7. Stop the worker for a while, and block the webhooks for a while. Does
   everything catch up?
8. Run `node ace ledger:check`, and compare the balance with Stripe's.

## Deleting an account

A contractor cannot delete their account while money for them is on its way. A
refund or a dispute after the payout does not stop them.
Otherwise invoices stay as they were issued, with the name on them, because
both parties have to keep them by law (in many countries for six to ten years).
They lose the link to the account. Billing details and the number of the payout
account are deleted. The account at Stripe is the contractor's own and is not
closed; whoever wants that asks Stripe.

The site never deletes invoices by itself. When the time you have to keep them
is over, that is a decision for you, and the triggers have to be taken off for
it on purpose.

## Another provider

Write a class that implements `PaymentProvider` in
`app/services/payments/provider.ts`, whose comments are the contract, and add
it to `app/services/payments/registry.ts`. The two promises that matter most:
the same reference never does anything twice, and an error says whether it is
certain that nothing happened.

Amounts are hundredths everywhere. A currency without them, like the yen, or
with thousandths, like the Kuwaiti dinar, is refused by the settings and by a
test, because offers and rates would have to learn about it first.
