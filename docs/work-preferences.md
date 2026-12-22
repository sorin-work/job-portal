# Availability, rates and work preferences

What a candidate says about when, how much, where and for what pay they
want to work. Everything is optional.

## Where it lives

- `candidate_preferences` holds the candidate's own answers, filled in on
  `/profile` (`PUT /profile/preferences`, which saves the whole form: a
  field that is not sent is cleared).
- The apply form is filled in from them, in a closed section with a line
  that says what will be sent. Changes there are for that advert and do not
  go back to the profile.
- `applications.preferences` keeps what was in the form when it was sent. A
  request without `preferences` stores nothing; the server never adds
  answers from the profile that the candidate did not confirm.

```json
{
  "availableFrom": "2027-03-01",
  "hoursPerWeek": 30,
  "minPay": { "amount": 60, "currency": "EUR", "period": "hour" },
  "employmentTypes": ["contract"],
  "remotePolicies": ["remote"],
  "timeZone": "Europe/Lisbon",
  "workPermits": [{ "country": "US", "needed": true }]
}
```

The fields of both forms are `availableFrom`, `hoursPerWeek` (1 to 80),
`minPay` with `minPayCurrency` and `minPayPeriod`, `shareMinPay`,
`employmentTypes[]`, `remotePolicies[]`, `timeZone` (an IANA name) and
`workPermits[][country]` with `workPermits[][needed]`; the apply form sends
them below `preferences`, the profile adds `openToWork`. A start date in the
past means right away. Work permit answers are about permission to work in a
country (`EU` stands for all of it), not about nationality.

## The minimum pay

Private unless `share_min_pay` is on. `sharedPreferences` in
`app/domain/availability.ts` drops a private one before the application is
saved, so there is nothing on the application that a page, an export or a
later feature could leak. To the employer a private minimum looks exactly
like none. There is no filter or sorting by pay. A shared minimum is shown
on the application page and stays out of the CSV.

## The employer's filters

`/employer/jobs/:id/applicants?start_by=2027-03-01&min_hours=30`, together
with `stage`, `q`, `sort` and `page`. Applicants whose answer does not fit
are left out, and the page says how many. Applicants who did not answer a
question that is filtered by stay in the list, marked, after the ones who
fit; the chosen sorting applies within both groups. Malformed values are
dropped.

## Helpers

`app/domain/availability.ts` is pure and shared with the pages:

- `overlapHours(zoneA, zoneB, date, hours?)`: hours both work at the same
  time, 9 to 17 on their own clock by default. It takes a date because
  summer time changes the answer.
- `comparePay(a, b)` and `convertPay(pay, period)`: a year is 12 months or
  2,080 hours (40 a week, 52 weeks, `PAY_ASSUMPTIONS`). Two currencies are
  not compared.
- `canStartBy(availableFrom, by)`: null when there is no answer.

`serializeOpenAvailability(preference)` in
`app/presenters/availability_presenter.ts` is for showing a candidate outside
an application, such as in a talent pool: null unless they are open to work,
and without a private minimum. It does not check whether the candidate agreed
to be found; the caller has to.
