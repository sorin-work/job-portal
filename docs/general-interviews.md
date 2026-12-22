# General interviews

A candidate takes a written interview about their field once and shows it to
the companies they pick. There is one per field: backend development, data and
analytics, product design, customer support. The turns, the clock, the page
and the scoring are those of [interviews.md](interviews.md) and
[scorecards.md](scorecards.md); this page has what is different.

It needs a model for the purpose `interview`, and an admin who has saved the
guide of the field. Until then nothing about it is shown.

## Trying it

```bash
LLM_KIND=fake LLM_MODEL=fake npm run dev
```

The demo data has a guide for every field. As `candidate@example.com` open
"General interviews" on the profile, take one, and attach it to an application
on the page of the application. As `demo@example.com` open that applicant.

## The rules

| What                   | Rule                                                              |
| ---------------------- | ----------------------------------------------------------------- |
| Valid                  | Six months from its end                                           |
| Again                  | Once a month, from start to start                                 |
| Counts                 | Ended complete or because the time ran out, with one answer in it |
| Free                   | An attempt that ended for a technical reason or had no question   |
| Attached               | One by one, never from the start, only to an open application     |
| Read by a team         | The latest one that counts, on an application it is attached to   |
| An attempt that counts | Deletes all earlier ones, with scores and corrections             |

They are in `app/domain/general_interview.ts`.

## An application is a copy, this is not

Everything else a company gets with an application is a copy from that day.
Attaching is something else: a permission to read the candidate's general
interview of that field. `application_general_interviews` therefore names the
application and the field and no interview.

- **A retake shows up by itself** on every open application it is attached to,
  as soon as it is over. Until then the team reads the one from before and
  sees no sign of the attempt. The candidate is told before the start, with
  the number of applications, and can take it off first.
- **After the application is over** (hired, rejected, withdrawn) nothing new
  arrives. The team goes on reading the interview that was there by then.
  When the candidate takes another one, that one is deleted and the team
  reads none. When a rejection is taken back, the latest one shows.
- **After six months** it stays where it is attached, with the date and a word
  that it is old. It was valid when it was attached, and a team must still be
  able to say what a decision was based on. New applications cannot get it.
- **While the company is suspended or the advert hidden** the team sees none.
- **Taking it off** works at any time, also on a closed application, and at
  once. The page says that the team may have read it already.

## What a company learns about other attempts

Nothing. The team is not told that there was an earlier interview, that one is
under way, that one broke off, or how many applications show it. An interview
that is gone, for whichever reason, looks like one that was never attached:
the page has nothing where it was, and an action on it gets the same message
as an action on an id that never existed. The candidate can attach one long
after applying, so a date after the application says nothing either.

What cannot be prevented: somebody who read an interview last week and finds a
different one today knows that there were two.

The guarantee does not hang on a query alone. The earlier interview is deleted
in the transaction in which the new one ends.

## Several companies, one scorecard

The model's suggestions are made once and are the same for every company.
A company can correct them for itself: `interview_score_corrections.company_id`
is required, and every read and write of a correction has it. Two adverts of
the same company share its corrections.

No company can have an interview scored again, because that would change what
the others see. It can ask for a scorecard while there is none.

Corrections name the interview that was on the page. After a retake they
change nothing, instead of ending up on the new one.

## Before the start

`INTERVIEW_TERMS` is one number for both kinds of interviews, and `field` on the
row says which of the two texts was on the page. The one for general
interviews exists since version 5 (`TERMS_WITH_GENERAL`): the readers are the
companies the candidate attaches it to, each correction stays with its company,
and what happens to an earlier interview. A start from a page with an older
version is refused. An interview for one company cannot be turned into a
general one: nobody agreed to that.

There is no "talk to a person instead", because no company is waiting. The
candidate can stop: the attempt is deleted, the one before stays, and the month
counts if there was a question.

## Deleting

The candidate can delete a field: the interview, the scores and what companies
corrected, and it comes off every application, so that a later one is not shown
anywhere by itself. The day of the last start stays, or deleting would be a way
around the month. All of it goes with the account.

## The guides

An admin writes them at `/admin/interviews`. A change of the content is a new
version and old ones cannot be changed; on and off is a switch of the newest
version and not a new one. A save from a page that is not about the newest
version is refused. An interview keeps the text it was held with (`guide`) and
its number (`guide_version`).

A field is an entry in `GENERAL_FIELDS`, with a label and a guide to start from
in `app/domain/general_guides.ts`. No page may import that file: what a good
answer shows would be in the script of every candidate.

## In the talent pool

Companies see that somebody has a valid general interview and in which field,
if the candidate ticked that on `/profile/visibility`. It is off for everybody.
It is not in the list of results and cannot be searched for.

## How it is built

`interviews` has either an `application_id`, or a `candidate_id` and a `field`; a
check in the database allows nothing else. So messages, scorecards, the claim on
a turn and on a scoring run, and whatever is added to them later work for both
without knowing. `app/services/interview_subject.ts` is the one place that tells
them apart.

- One open attempt per candidate and field: a unique index.
- The candidate's row is locked before their general interviews, for the end of
  an attempt, attaching, deleting and the start of an application alike. No
  lock is held while a model works.
- `shownOn(application)` in `app/services/general_interview_service.ts` is the
  only way from a company to a general interview.
- Rolling back the migrations deletes the general interviews: the old tables
  have no place for them.

| Table                            | What                                                  |
| -------------------------------- | ----------------------------------------------------- |
| `general_interview_guides`       | A row per field and version                           |
| `general_interview_attempts`     | When a candidate started last, per field              |
| `application_general_interviews` | Which fields an application shows                     |
| `interviews`                     | New: `candidate_id`, `field`, `guide_version`         |
| `interview_score_corrections`    | New: `company_id`, unique with the card and the topic |
| `talent_profiles`                | New: `show_interviews`                                |

| Route                                                                                  | Who       | What                         |
| -------------------------------------------------------------------------------------- | --------- | ---------------------------- |
| `GET /profile/interviews`                                                              | Candidate | All fields                   |
| `POST /profile/interviews/:field`                                                      | Candidate | Opens one, confirmed address |
| `POST /profile/interviews/:field/stop`                                                 | Candidate | Stops and deletes an attempt |
| `DELETE /profile/interviews/:field`                                                    | Candidate | Deletes everything           |
| `POST`, `DELETE /applications/:id/general-interviews/:field`                           | Candidate | Attaches, takes off          |
| `POST /employer/applications/:id/general-interviews/:interview`                        | Employer  | Scores it, if it is not      |
| `PUT`, `DELETE /employer/applications/:id/general-interviews/:interview/topics/:topic` | Employer  | Corrects a score             |
| `GET /admin/interviews`, `GET`, `PUT /admin/interviews/:field`                         | Admin     | The guides                   |

`/jobs/:ref/apply` takes `generalInterviews`, a list of fields. There are no new
variables.
