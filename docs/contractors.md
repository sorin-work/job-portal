# Contractors and timesheets

After the hire, people work. A company starts an _engagement_ with somebody it
hired: a rate per hour, a weekly limit, a first and maybe a last day. The
contractor enters time per day and submits the week, the company approves it
or sends it back, and what is approved is locked. Paying for it is not part of
this; it starts from the approved weeks.

**The hours are what a person says they are.** Nobody and nothing measures them:
no timer, no screenshots, no activity, no location, and no plan to add any. The
company's side of the bargain is a look at the week and a yes or no.

To try it with the demo data: `candidate@example.com` works for the company of
`demo@example.com`. Two weeks are approved and last week waits, a little above
the limit. _Work_ is in the navigation of both.

## The engagement

Started from the application of somebody in the stage "hired", on the card
"Work" there. With an [accepted offer](offers.md) the form is filled in from it;
after an engagement that ended, from that one; otherwise from the advert.

- **With an accepted offer for a contractor by the hour**, the first engagement
  has the same currency and at least that rate. Somebody said yes to it.
- **Without an offer** the company enters what was agreed elsewhere. The
  contractor gets the terms by email and sees them before entering time.
- One person can have several engagements with a company, but never two from
  the same application for the same day.
- It can start up to a year in the past, because paperwork is late.
- The currency never changes. For another one, end the engagement and start a
  new one.
- Moving the application to another stage later does not touch the engagement.
  It is ended with its last day.

Everybody who works for the company can start engagements, change them and
approve hours, as they can move applicants and hire. The audit log has who did.

### Another rate

A change starts at a day and drops what was planned after it. `engagement_rates`
has one row per rate, and a week may have two.

| The change                                  |                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------ |
| Starts in or before the last approved week  | Refused. Those weeks keep their rate                                     |
| Is higher, and starts on a day already past | Fine, for weeks that are not approved                                    |
| Is lower, and starts today or earlier       | Refused: work that is done does not get cheaper                          |
| Touches a week that waits for approval      | The week gets a new version, so an approval of the old amount is refused |

### The end

The last day can be moved to today or later, or taken away. No day after today
can have time in it, so ending early never cuts off work. Open weeks go on as if
nothing had happened: they can be entered, submitted, approved and corrected
after the end, without a deadline.

An engagement in which no time was entered can be removed instead.

## The week

- Weeks run **from Monday to Sunday** (ISO 8601) and are named by their Monday,
  in the address too: `/work/12/weeks/2026-12-28`. A week across the end of a
  month or a year is one week. Days have their own dates and rates, so a sum
  per month can be made from `timesheet_days`.
- **It is over when Sunday is over for the contractor.** `engagements.time_zone`
  comes from their work preferences and only they can change it. It decides
  which day it is and nothing else; days are plain dates. The company does not
  see it.
- An engagement that starts on a Wednesday has a first week of five days. The
  weekly limit is not cut for it.
- Time is typed as `7:30`, `7.5` or `7,5` and stored in minutes, up to 24 hours a
  day. Days to come cannot be filled in.
- A week can be submitted **from Friday on**, or on the last day of an engagement
  that ends earlier. Before that an approval would lock days that are still to
  come. Somebody who works on Saturday after submitting takes the week back, or
  writes a correction.
- A week without time is not submitted. There is nothing to approve.

| Status      | Who has it     | What can happen                                                                   |
| ----------- | -------------- | --------------------------------------------------------------------------------- |
| `draft`     | The contractor | Save, submit. The company does not see that it exists                             |
| `submitted` | The company    | Approve, send back. The contractor can take it back                               |
| `returned`  | The contractor | As a draft, with the company's reason. New numbers show only once it is submitted |
| `approved`  | Nobody         | Locked for good. Only a correction can add to it                                  |

### Above the limit

More than the limit **can be entered and submitted**. A record of working time
that refuses true hours would be wrong, and the contractor would write them
somewhere else. The week is marked for both sides, and the approval needs a
separate tick for the hours above the limit. The company can send the week back
instead. The limit of the moment is copied into the approved week.

### What an approval is about

`timesheets.version` goes up whenever the approver would see something else: days
saved, submitted again, another rate or limit. The page sends the version it
showed, and the approval of any other is refused with "has changed since you
opened it". Every change holds the locks on the application and the engagement,
in this order, so approving, taking back, changing the rate and deleting the
account happen one after the other.

**Nobody decides about their own hours, rate or dates.** An admin works for the
[house company](house-adverts.md) and can have been hired by it before. They see
their own week in the company's list and get a refusal; if nobody else is there,
a colleague has to be invited. `/work` is open to every account for that reason.

### Mistakes in an approved week

Nothing edits an approved week. A **correction** is another row for the same
week, numbered 1, 2 and so on, that holds the difference: "Tuesday, 1:35 less".
It is submitted and approved like a week, with a reason. Until then the
approved hours count, and they stay on record afterwards.

- The contractor writes how the week should have been; the app works out the
  difference to everything approved so far. One open correction per week.
- The company can ask for one. That opens a correction with the reason, for the
  contractor to fill in. They may discard it if they see it otherwise: then the
  approved hours stay, and the two have to talk.
- Minutes and amount can be below zero. The rows of a week always add up to
  exactly what the corrected week is worth.

## Money

Rates and amounts are integers in hundredths of the currency, as in offers, and
time is integer minutes. `amountOf` in `app/domain/hourly_pay.ts` rounds half up,
**once per rate and week**, so each line "12:20 hours at €33.30" can be checked by
hand and the lines add up to the total. The amount is stored with the approval,
together with the rate of each day. Use `timesheets.amount`; do not work it out
again.

## Emails

| Email                      | To             | When                                                                                                                                      |
| -------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Weeks wait for approval    | The team       | An hour after the first one came in, with everything that waits. Weeks taken back or decided by then are left out. No names in it         |
| Approved, or sent back     | The contractor | At once, with the reason. Left out when the week was submitted again already                                                              |
| Last week is not submitted | The contractor | Once, on Monday from nine where they are; on Tuesday if the scheduler was away. Not for a week that was sent back. Holidays are not known |
| Started, changed, removed  | The contractor | At once, with the terms as they are                                                                                                       |

The team is every owner and recruiter; a hiring manager gets an email of their
own with the weeks of the people hired for their adverts. Admins can turn the first one off on
`/admin/house` (topic `work`).

## When things change

| What happens                       | Then                                                                                                      |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Company suspended                  | No new engagement and no later end. Hours can still be entered, submitted and approved: the work was done |
| Somebody leaves the company        | Their approvals stand. When the account is deleted, "Former member"                                       |
| The last person leaves the company | Nobody can approve; the contractor's page says so                                                         |
| The contractor deletes the account | See below                                                                                                 |

### A deleted account

The approved hours are what the company paid for and has to be able to show, so
they are its records and not the contractor's.

- **Stays:** the engagement with title, rates, limit and dates, ended today at the
  latest; approved weeks with days, minutes, rates, amounts and who approved.
- **Goes:** weeks that are not approved, also submitted ones; every note and
  reason, because it is the person's own text; the time zone; the link to the
  account. The name was never copied: it comes from the application, which is
  anonymous from then on. An engagement without an approved week goes as a whole.

An [accepted offer](offers.md) also outlives the account, and it has the name in it.
Where there is one, the company can still tell whose hours these are. The privacy
page says that.

`forgetContractor` in `app/services/engagement_service.ts` does it, called by
`deleteAccount`. The account page and the privacy page say so.

## Routes

All below `/work` are for the contractor and a 404 for everybody else. All below
`/employer/work` are found through the company.

| Method | Path                                  | What                                                                              |
| ------ | ------------------------------------- | --------------------------------------------------------------------------------- |
| GET    | `/work`                               | Engagements, with the last two weeks and older open ones                          |
| GET    | `/work/:id`                           | One engagement, all weeks, `?page=`                                               |
| PUT    | `/work/:id/time-zone`                 | `timeZone`                                                                        |
| GET    | `/work/:id/weeks/:monday`             | One week                                                                          |
| PUT    | `/work/:id/weeks/:monday`             | `days` (`day`, `time`, `note`), `submit`                                          |
| POST   | `/work/:id/weeks/:monday/take-back`   | Take back what waits: the week or its correction                                  |
| PUT    | `/work/:id/weeks/:monday/correction`  | `days` as they should have been, `reason`, `submit`                               |
| DELETE | `/work/:id/weeks/:monday/correction`  | Discard one that is not submitted                                                 |
| GET    | `/employer/work`                      | What waits, who works here, `?show=ended`, `?page=`                               |
| GET    | `/employer/work/new?application=`     | The form                                                                          |
| POST   | `/employer/work`                      | `applicationId`, `title`, `currency`, `rate`, `weeklyHours`, `startsOn`, `endsOn` |
| GET    | `/employer/work/:id`                  | One engagement                                                                    |
| PUT    | `/employer/work/:id`                  | `title`, `weeklyHours`, `endsOn`                                                  |
| POST   | `/employer/work/:id/rates`            | `rate`, `startsOn`                                                                |
| DELETE | `/employer/work/:id`                  | Only without any time in it                                                       |
| GET    | `/employer/work/weeks/:id`            | A sheet, by its id                                                                |
| POST   | `/employer/work/weeks/:id/approve`    | `version`, `acceptOverLimit`                                                      |
| POST   | `/employer/work/weeks/:id/return`     | `version`, `reason`                                                               |
| POST   | `/employer/work/weeks/:id/correction` | `reason`: ask for a correction                                                    |

Limits: 120 changes of weeks in 10 minutes, and 60 changes of engagements an hour,
per account.

## Tables

- `engagements`: `company_id`, `application_id`, `contractor_id` (null when the
  account is gone), `offer_id`, `title`, `currency`, `weekly_limit_minutes`,
  `starts_on`, `ends_on`, `time_zone`, `reminded_for`, `created_by_id`.
- `engagement_rates`: `rate` per hour from `starts_on` until the next row.
- `timesheets`: one per week (`week_starts_on`, a Monday) and `correction` (0 for
  the week itself), `status`, `version`, `minutes`; from the approval on `amount`,
  `weekly_limit_minutes`, `approved_at`, which a check ties to the status;
  `correction_reason`, `return_reason`, `submitted_at`, `announced_at`.
- `timesheet_days`: `day`, `minutes`, `note`, and `rate` from the approval on.

## Code and tests

- `app/domain/weeks.ts`, `hourly_pay.ts` and `engagements.ts`: all rules without
  a database, shared with the pages.
- `app/services/engagement_service.ts` and `timesheet_service.ts`: every change
  goes through `changeEngagement`, which takes the locks.
- `remindOfWeeks` and `announceWaitingWeeks` are called by the scheduler.
- Audit actions `work.*`. No new variables.
- Tests: `tests/unit/weeks.spec.ts`, `hourly_pay.spec.ts`, `engagements.spec.ts`,
  and `tests/functional/contractors.spec.ts`.

## Not in it

Paying (a later item), several approvers in turn, expenses, projects or tasks
within a week, and holidays.
