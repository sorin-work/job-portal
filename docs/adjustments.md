# More time, breaks and a person instead

Some people need longer: they use a screen reader, write in a second language,
are ill or simply slow under a clock. Everything with a clock therefore lets
the candidate choose more time, for no reason and without anybody finding out.
Everybody can take breaks, and whoever would rather not talk to a program can
ask for a person.

That somebody asks for an adjustment can point to a disability. It is treated
like data about health: as little as possible is stored, nobody but the
candidate sees it, and it goes with the account.

## More time

Before the start, next to the button, there are three choices: the usual time,
half as much again, or double. There are two steps up because a quarter more
is too little to help with limits of 10 to 90 minutes, and more than two would
ask people to estimate themselves. It is granted at once. There is no field for
a reason, and nobody to ask.

"Use this every time" keeps the choice for all interviews, tests, exercises and cases.
It can be changed at every start and on the profile. Without it nothing is
stored beyond the clock that runs.

`timeFor(limit, choice)` in `app/domain/adjustments.ts` is the only place that
knows how much time somebody has. Everything with a clock asks it at the start
and keeps the answer, so a later change does not move a running clock:

| What                                   | Where it asks                       | Where the time is kept            |
| -------------------------------------- | ----------------------------------- | --------------------------------- |
| Interviews, written, spoken or general | `start`, `takeTurn` in the service  | `interviews.minutes_allowed`      |
| Coding exercises                       | `start`, `resume`                   | `coding_attempts.minutes_allowed` |
| Cases                                  | `start`, `resume`                   | `case_attempts.minutes_allowed`   |
| Skill tests                            | `startAttempt`                      | `skill_test_attempts.ends_at`     |
| Video answers                          | `longestVideo`, double for everyone | Nowhere                           |

- `minutes_allowed` is written for everybody, with the usual time as well.
- When it is over, the choice is forgotten: `minutes_allowed` is empty, what was
  used is cut to the usual limit, and the end of a test is when it was handed
  in. The start, the end and the time of each answer stay in the database, as
  before, and only the candidate sees the last.
- Skill tests and general interviews belong to no company. The site grants it.
- "Let them continue" by the company is a new clock and a new choice.
- A video answer has no clock, but the team sees how long a video is. A wish
  for more would show, so everybody may take double without asking.
- One recording of a spoken answer ends after three minutes for everybody.
  Another can follow, so this limits nobody.

## Breaks

Breaks are for everybody and have to be asked of nobody.

- **Interviews**: between two questions, with "Send and take a break". The
  clock only runs while a question is open, and the next question is not
  written before they are back, so there is nothing to look up. They can come
  back within the time in which an interview is open (24 hours and the limit).
- **Exercises, cases and skill tests**: everything is on the page from the start, so a
  break is also time to look things up. It hides the page, stops the clock and
  takes no code and no ticks. All breaks together last half of the usual limit
  and at most 30 minutes, in as many pieces as they like. When none is left the
  clock goes on by itself, also with the page closed. Somebody who copied the
  task beforehand can think about it during a break; that is why there is a
  limit and why it is the same for everybody.

A break leaves nothing in the [notes on how an answer was
written](interview-signals.md): they belong to a question, and none is open.

## A person instead

"I would rather talk to a person" on the page of an interview goes to the
company as a request. It is told that the applicant would rather talk to a
person than take this interview, and nothing about why. On the page of the
applicant the team can

- offer times for a [talk](talks.md), which is an answer until the company
  calls the talk off,
- say that it is in touch already, or
- ask for the interview after all. The applicant then has at least 14 days, and
  a new clock if they had started.

The candidate sees on the page of the interview whether there is an answer and
gets an email with it. After three days without one the team is reminded, once.
The invitation does not run out meanwhile: the days of waiting are added when
the candidate changes their mind. That is possible as long as they had not
started and the team has not answered with one of the last two; a talk that was
offered stays, and they may do both. General interviews have nobody to ask.

## What a company sees

Nothing about time or breaks. The hard part is what gives it away without
saying it: "70 of 45 minutes", or a start and an end. These were the places,
and they are now the same for everybody, because leaving something out only for
some would show who they are:

| Place                               | Before                                     | Now                                         |
| ----------------------------------- | ------------------------------------------ | ------------------------------------------- |
| Card of the interview               | Start and end to the second, "x of y"      | The days; no minutes                        |
| The same while it runs              | Until when it is open                      | Only until when an invitation can be taken  |
| General interview on an application | End to the second, "x of y minutes"        | The day                                     |
| Under each answer                   | How long it took, when the first text came | Pasted text and page in the background only |
| Card and page of an exercise        | Start and end to the second, "x of y"      | The days                                    |
| The runs of an exercise             | When each was                              | Their order                                 |
| Video answers                       | Length, up to the limit                    | Length, up to double for everybody          |

Without any duration, before and now: lists of applicants, CSV files, the
public API, webhooks, scorecards, the hiring report, the activity log, usage
of AI models and emails. The prompts of the interviewer and of the scoring say
nothing about time, so the models do not know either, and
[score checks](score-checks.md) use invented interviews without a clock.

What stays: the page of an applicant says that an interview is running, and the
team gets an email when it is over. Somebody who looks at the page all the time
could measure that. The date of a suggested score gives away the end as well,
but nothing gives away the start.

`tests/functional/adjustments.spec.ts` lets two applicants take the same
interview and exercise, one with double time and a break, and compares what the
company and the models get. Whoever adds a time to a page for a company should
expect it to fail.

## Technical

No environment variables.

| Route                                           | Who       | What                                                  |
| ----------------------------------------------- | --------- | ----------------------------------------------------- |
| `PUT /profile/time`                             | Candidate | `moreTime` for every time: `none`, `half` or `double` |
| `POST /exercises/:id/break`, `/back`            | Candidate | Starts a break, with the code; ends it                |
| `POST /skill-tests/attempts/:id/break`, `/back` | Candidate | The same for a test                                   |
| `POST /interviews/:id/take-back`                | Candidate | The interview after all                               |
| `POST /employer/applications/:id/person`        | Team      | `answer`: `contacted` or `interview`                  |

The starts of interviews, exercises and tests, and `next` and `resume` after
"Let them continue", take `moreTime` and `always`. A page that sends neither
gets the choice for every time.

| Table and columns                                                         | What                                            |
| ------------------------------------------------------------------------- | ----------------------------------------------- |
| `time_choices`: `user_id`, `more_time`                                    | Only for "every time"; no row is the usual time |
| `interviews`: `minutes_allowed`                                           | Only while it runs                              |
| `interviews`: `person_answer`, `person_answered_at`, `person_reminded_at` | The request for a person                        |
| `coding_attempts`: `minutes_allowed`, `break_until`, `break_seconds_used` | Only while it runs                              |
| `skill_test_attempts`: `break_until`, `break_seconds_used`                | Only while it runs                              |

Code: `app/domain/adjustments.ts` (the rules), `app/services/adjustments.ts`
(choice and breaks), `app/services/person_requests.ts` and `person_state.ts`,
`inertia/components/adjustments.tsx`. The scheduler reminds teams with
`remindOfPersonRequests()`. The choice is never logged or counted.
