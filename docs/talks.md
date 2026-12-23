# Booking a talk with a person

The team offers an applicant a few times, the applicant picks one in their own
time zone, and both sides get an email with a file for the calendar. Either side
can move or cancel the talk. Booking never moves the application to another
stage.

## Trying it

In the demo data `candidate@example.com` has times to pick from: _Applications_,
then "The company would like to talk to you". `demo@example.com` sees the same
talk on the application of Casey Candidate, with one time that somebody else has
booked already; Casey does not see that one.

## How it goes

1. On an application somebody of the team opens "Offer times" and types days and
   times in a time zone, how long the talk is, where it is (a meeting link, a
   phone number or an address) and which colleagues take part.
2. The applicant gets an email and opens the page. The times are shown in the
   zone of their [preferences](work-preferences.md), else in that of the browser.
   It can be changed, and it is always named. They pick a time, ask for other
   ones with a note, or say no.
3. The applicant and every colleague who takes part get an email with the
   calendar file.
4. The applicant can move the talk to another time that is still on offer. The
   team moves it by giving the time up and offering others, because only the
   applicant picks a time. Both can cancel until it starts.
5. The day before there is a reminder.

There is one talk at a time for an application, and another one can follow when
it is over or cancelled.

## Who gets an hour

The same hour can be offered to several applicants. The first one gets it, and
it disappears for the others. This is a rule of the database: `talk_people.busy`
is the booked time of a colleague, and an exclusion constraint refuses a second
one that overlaps. Two applicants who press the button at the same moment both
reach the constraint, and one of them reads that the time is not available any
more. What is read before (`takenTimes`) only decides what is shown.

- A talk may begin when another one ends.
- When a booked talk is moved or cancelled, its time is on offer again for
  everybody it was offered to.
- A booked time cannot be withdrawn: a foreign key points at it.
- A page that is out of date changes nothing. Picking and moving name the time
  that was shown as booked, and are refused if that is another one by now.

## What each side learns

| What                             | The applicant               | The team                                         |
| -------------------------------- | --------------------------- | ------------------------------------------------ |
| Names of the colleagues          | From the start              | Yes                                              |
| An address                       | Before picking              | Yes                                              |
| A meeting link or phone number   | Once a time is booked       | Yes                                              |
| That a time is taken             | It is missing, without word | Which colleague has another talk, not with whom  |
| The time zone of the applicant   | -                           | Only if it was shared with the application       |
| Notes of the applicant           | Yes                         | On the page, never in an email                   |
| Email addresses of the other one | No                          | As on the application; not in the calendar files |

## Summer time

A typed time is a day and a clock time in a named zone. `momentsAt` in
`app/domain/local_time.ts` answers with the moments that means:

- one as a rule,
- none in the hour that is skipped when summer time starts: the form says so,
- two in the hour that comes twice when it ends: the form asks which one, and
  shows both with their offset, such as GMT+2 and GMT+1.

The browser and the server use the same function. What is stored is the moment,
so later changes of the clocks do not touch it. Times can be offered up to 180
days ahead; beyond that the rules themselves may change.

## When other things change

| What happens                             | Times on offer                                                                  | A booked talk                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Moved to another open stage              | Stay                                                                            | Stays                                                                        |
| Withdrawn or rejected                    | End, also if the rejection is taken back later                                  | Is cancelled, everybody is told                                              |
| Hired                                    | End                                                                             | Stays, can be cancelled and not moved                                        |
| Advert closed or expired                 | Stay                                                                            | Stays                                                                        |
| Advert hidden, company suspended         | On hold                                                                         | On hold: no reminder, and the page does not show the place. Can be cancelled |
| A colleague leaves the company           | The others go on; without any, no time is shown until the team chooses somebody | The others go on; without any, it is cancelled and both sides are told       |
| Less than an hour before, or in the past | Not shown, cannot be picked                                                     | Can be moved and cancelled until it starts                                   |
| The candidate deletes their account      | Deleted                                                                         | Deleted; the colleagues get a cancellation without a name                    |

Being an admin ends without a word to the app, so the scheduler looks for people
who are gone as well (`releaseAbsentPeople`).

## The calendar file

`calendarFile` in `app/domain/calendar_file.ts` is a pure function and writes
what RFC 5545 and 5546 ask for. There is no library behind it: it is one event
without repetitions, and with times in UTC it needs no rules about time zones.

- `METHOD:REQUEST` for a booked or changed talk, `METHOD:CANCEL` for one that is
  off. The `UID` belongs to the talk and stays; `SEQUENCE` starts at 0 and rises
  with every change, so that calendars change the entry they have.
- Everybody gets a file of their own in which they are the only `ATTENDEE`, so
  no address is passed on. The organizer is `MAIL_FROM`.
- They have accepted already and no answer is wanted (`RSVP=FALSE`). Declining in
  the calendar tells nobody; the email says so and links to the page.
- `CLASS:PRIVATE`, because colleagues at the present job may see the calendar.
- Text is escaped, control characters are dropped, and lines are folded at 75
  bytes without cutting a character.

A meeting link is text somebody typed: it has to be https, with a real host name
and without a user name in front of it. It is never in a subject or another
header, and the app does not open it.

The files were checked against the RFC by tests and read in emails as they were
sent. They have not been tried in Outlook, Google or Apple calendars.

## Emails

| Name                | To                                         | When                                                                     |
| ------------------- | ------------------------------------------ | ------------------------------------------------------------------------ |
| `talk_invitation`   | The applicant                              | Times are offered, or more of them                                       |
| `talk_booked`       | The applicant and the colleagues, one each | Booked, moved, or another place or other people. With the file           |
| `talk_cancelled`    | The same, as far as it concerns them       | Cancelled, given up by the team, or no longer taking part. With the file |
| `talk_times_wanted` | The colleagues                             | No time suits the applicant. Once for the times on offer                 |
| `talk_reminder`     | The applicant and the colleagues           | 24 hours before                                                          |

They are queued in the transaction of the change. One that was overtaken by the
next change is not sent, and a reminder only if the talk is still at the time it
was written for. A talk that moves gets a reminder for its new time. Somebody who
books less than 24 hours ahead gets none.

## Limits

| Limit                          | Value                      | Where                   |
| ------------------------------ | -------------------------- | ----------------------- |
| Times on offer for a talk      | 20                         | `TALK_LIMITS`           |
| Colleagues                     | 8                          | the same                |
| Picking, moving and cancelling | 30 an hour for an account  | `start/limits/talks.ts` |
| Changes by the team            | 120 an hour for an account | the same                |

## Routes

| Route                                      | What                                                                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /talks/:id`                           | The candidate's page                                                                                                         |
| `POST /talks/:id/pick`                     | `slot`, `zone`, and `insteadOf` to move a booked talk                                                                        |
| `POST /talks/:id/none-fits`                | `note` (optional): asks for other times                                                                                      |
| `POST /talks/:id/cancel`                   | `note` (optional)                                                                                                            |
| `GET /employer/applications/:id/talk`      | The team's page                                                                                                              |
| `POST /employer/applications/:id/talk`     | `zone`, `times[]` with `date`, `time` and `turn` (`first`, `second`), `minutes`, `placeKind`, `place`, `people[]`, `message` |
| `PUT /employer/talks/:id`                  | `placeKind`, `place`, `people[]`, `message`                                                                                  |
| `POST /employer/talks/:id/times`           | `zone`, `times[]`, and `insteadOf` to give up the booked time                                                                |
| `DELETE /employer/talks/:id/times/:slotId` | Withdraws a time                                                                                                             |
| `POST /employer/talks/:id/cancel`          | Cancels the talk                                                                                                             |

## Tables

- `talks`: `application_id`, `status` (`open`, `booked`, `cancelled`, `done`),
  `cancelled_by` (`candidate`, `team`, `closed`, `left`), `slot_id` of the booked
  time, `minutes`, `place_kind` (`link`, `phone`, `address`), `place`, `message`,
  `uid` and `revision` for the calendar, `team_zone`, `candidate_zone`,
  `candidate_note`, `asked_at` and `reminded_at`. A partial unique index allows
  one open or booked talk per application.
- `talk_slots`: `starts_at` and `ends_at` of a time on offer.
- `talk_people`: `talk_id`, `user_id` and `busy`, the booked time as a range.

There are no variables for this.

## Connecting a calendar

Google and Microsoft calendars are not connected. What it would take:

- `takenTimes` in `app/services/talk_facts.ts` is the one place where a time turns
  out not to be free. It would ask for the busy hours of the colleagues, from a
  copy and not while a page is loading.
- `announce` and `cancelTime` in `app/services/talk_service.ts` are the two places
  every change of a booked time goes through. A job that writes to a calendar
  belongs there, in the same transaction, and finds its entry by `talks.uid`.

## Building on it

`app/services/talk_service.ts` is the only place that changes these tables.
`closeTalk(applicationId, to, trx)` belongs to every way an application can end,
and `releaseAbsentPeople(companyId)` to every way somebody can leave a company.
