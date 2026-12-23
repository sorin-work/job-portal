# Notifications

Everything the app has to tell somebody is at the bell at the top of the page, for
candidates, employers and admins. Per kind of news people choose whether they also
get an email at once, a summary once a day, or no email.

Whoever chooses nothing gets every email, as before there was a choice.

## From an event to the bell

A feature sends an email as ever: a class that extends `QueuedMail`, and
`mail.sendLater(...)`, see [background-jobs.md](background-jobs.md#emails). There is no
second call for the bell. When it is the email's turn, the worker

1. makes it from the database with `fromQueue()`. Null means that there is nothing to
   say any more, and nothing happens;
2. looks up everybody it goes to and what they have chosen for its kind (`sortOut` in
   `app/services/notification_service.ts`, the one place where this is decided);
3. adds an item to the bell of each of them;
4. takes those out of the address line who want a summary or no email, and sends the
   rest.

A job that runs twice adds no second item: the reference of the job is unique per
person. A person without an account, such as somebody who is invited, just gets the
email.

### Which email is which kind

`MAIL_KINDS` in `app/domain/mail_kinds.ts` names every email. It is a
`Record<MailName, ...>`, so a new email does not compile until somebody has decided:

| Value             | Email                     | Bell | For                                                          |
| ----------------- | ------------------------- | ---- | ------------------------------------------------------------ |
| a kind            | as chosen                 | yes  | everything else                                              |
| `always_and_bell` | always                    | yes  | money, and what stops working                                |
| `always`          | always, or its own switch | no   | links that open an account, receipts, moderation, job alerts |

An email whose payload has a secret or somebody's words in it has to be `always`,
because an item keeps the payload.

### The kinds

In `app/domain/notification_kinds.ts`. The names are stored, so they stay.

| Kind           | For        | What                                                            |
| -------------- | ---------- | --------------------------------------------------------------- |
| `moves`        | candidates | Decisions about applications, and offers                        |
| `invitations`  | candidates | Interviews, coding exercises, video questions, times for a talk |
| `requests`     | candidates | Companies from the talent pool                                  |
| `places`       | candidates | Places in projects                                              |
| `own_work`     | candidates | Terms, decided hours and reminders of a contractor              |
| `questions`    | candidates | Answers to what they asked about an advert                      |
| `applications` | teams      | New and withdrawn applications, answers to offers, and so on    |
| `interviews`   | teams      | Interviews, exercises and video questions that ended            |
| `contacts`     | teams      | Somebody said yes to a request                                  |
| `work`         | teams      | Hours that wait for approval                                    |
| `adverts`      | teams      | Adverts that end soon, and questions about them                 |
| `talks`        | both       | Booked, moved, cancelled, and the reminder the day before       |

The five for teams are the topics in `TEAM_MAIL`. `talks` has no summary: it would
come after the talk. The file for the calendar is only in the email, and the page of
the choice says so.

## The team

One event is one email job and one message to the whole team, with everybody but the
first in the blind copy. It was like that before; what is new is that everybody can
leave it for themselves, and that a summary leaves out what a colleague has already
dealt with.

Who hears of something is answered by `mailAddressesOf` in
`app/services/company_people.ts` and nowhere else, for the email and the bell. Its
option `about` says which application, advert or project it is about, so a rule about
what a colleague may see belongs there. The bell asks it again whenever it is opened.

`tellCompany` in `app/services/company_news.ts` is where a new application and the end
of a written interview pass through, inside the transaction of the event. Whatever
else should tell a company about these is called from there.

For the house company an admin says on `/admin/house` which topics concern them. What
they leave out is neither sent nor at the bell. How the rest arrives is the same
choice as everybody's.

## The bell

An item has the name of the email, the ids the queue had for it and the path it leads
to: no text and no name. The line on `/notifications` is the subject of the email as it
would be written now. So

- a changed title is right, and nobody's name survives their account in an item;
- what does not hold any more (a talk that was moved, a request that was answered, an
  advert that was closed) is not shown and deleted on the spot;
- whoever is not somebody the email would go to now does not see it.

An item is read when its page is opened, by the bell, by an email or by any other way.
Reading is per person. The number is one query per page, over an index of unread
items, and the same statement marks what the page is about as read. It leaves out
companies the person does not work for any more. Pages that ask for a part of their
props again and again do not ask for the number.

The number counts unread items. When something unread stops being true without anybody
opening it, it still counts until the list is opened, or until news about the same
page takes its place.

Items are deleted after 90 days, read or not.

## The daily summary

The scheduler calls `sendDueSummaries` on every round. A summary leaves at the first
round after 08:00 in the time zone of the person: the one of the browser they made the
choice in, or else of their work preferences, or else UTC. It has everything that
arrived since the last one and is unread at the moment of sending. The same line
several times is one line with a number. When nothing is left, no email is sent.

The items leave the list in the transaction that queues the email, with the person's
settings locked, so two schedulers send one.

## Turning off by a link

An email of a kind that goes to one person has a link that turns this kind off, at its
end and as `List-Unsubscribe`; the summary has one for itself. As for job alerts,
opening the link only asks and a button does it, because mail scanners open links. It
works without signing in: the address is signed and names the account and the kind. It
turns emails off and nothing else.

A message to several people has no such link, only one to the page of the choice.

## Routes

| Method | Path                              | What                                                          |
| ------ | --------------------------------- | ------------------------------------------------------------- |
| GET    | `/notifications`                  | The list, newest first; `?before=` an id for older ones       |
| GET    | `/notifications/:id`              | Marks it as read and goes to what it is about                 |
| POST   | `/notifications/read`             | Marks everything up to the item `upTo` as read                |
| GET    | `/notifications/settings`         | What one gets by email                                        |
| PUT    | `/notifications/settings`         | `choices`: `now`, `daily` or `here` per kind; `timeZone`      |
| GET    | `/notifications/stop/:user/:kind` | Asks whether to stop a kind, or `summary`. Signed, no sign-in |
| POST   | `/notifications/stop/:user/:kind` | Stops it. The same signature                                  |

All but the last two need somebody who is signed in, of any role.

## Tables

`notifications`, one row per person and event:

| Column                  | What                                                               |
| ----------------------- | ------------------------------------------------------------------ |
| `user_id`               | Whose bell. The rows go with the account                           |
| `company_id`            | For news about the work for a company; null for news about oneself |
| `mail`, `data`          | The email and its payload, ids only                                |
| `path`                  | Where it leads. Opening that page is reading it                    |
| `reference`             | The job it came with; unique together with `user_id`               |
| `in_summary`            | Waits for the daily summary                                        |
| `read_at`, `created_at` |                                                                    |

`notification_settings`, one row per person who has chosen something:

| Column       | What                                                       |
| ------------ | ---------------------------------------------------------- |
| `choices`    | JSON, the kinds that are not at once: `{"moves": "daily"}` |
| `time_zone`  | Of the browser at the last choice                          |
| `summary_at` | When the last summary was queued                           |

When a candidate deletes their account, the items of companies about their
applications, offers, talks and requests are deleted with it.
