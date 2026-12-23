# Interview kits for people

A kit says what the team asks applicants of an advert about. Everybody who
talks to an applicant fills in a form of their own, in words, and reads the
forms of the others only after sending it. One page then shows the forms next
to the model's [scorecard](scorecards.md), topic by topic.

No model is involved, nothing is added up, and no application moves by itself.

## Trying it

In the demo data `recruiter@example.com` has sent a form about Tom Okafor.
`demo@example.com` sees on his application that there is one, and can write
their own or choose to read without writing.

## The kit

One per advert, at `/employer/jobs/:id/interview-kit`, linked above its
applicants: 1 to 8 topics, each with up to six questions and what a good answer
shows. A topic is that of [the guide](interviews.md) with questions added
(`KitTopic` in `app/domain/interview_kit.ts`). "Start from its topics" copies
those of the guide into the form of the page. Neither follows the other
afterwards. A copied advert gets a copy of the kit.

Two topics cannot have the same name, because forms and scorecards are matched
by it.

**A form keeps the kit as it was when somebody began it.** A later change
changes no form, and the page of a draft says that there was one. Where two
forms had a different "what a good answer shows", the side by side page says
what each of them had.

## The form

At `/employer/applications/:id/form`. Each topic has a level and a note. The end
is a recommendation and why.

| Levels                   | Recommendations           |
| ------------------------ | ------------------------- |
| Clearly shown            | Go on with this applicant |
| Mostly shown             | Rather go on              |
| Only partly shown        | Rather not go on          |
| Not shown                | Do not go on              |
| We did not talk about it | I cannot say              |

They are words on purpose, and there is no number behind them. Do not add one:
it would be averaged.

A form can be begun while the application is open. A draft from before a
decision can still be sent. Sending needs a level for every topic, something
about at least one of them, a recommendation and a reason, so nobody opens the
other forms with an empty one.

The page of a [talk](talks.md) has a line that leads to the form once a time is
booked. A talk is not needed for it: many are arranged elsewhere.

### Nothing gets lost during a conversation

- Every key goes into the browser (`localStorage`) at once, and to the server
  two seconds after the last one, every ten seconds at the latest.
- Without a connection the page says that the server does not have it, that
  writing can go on, and tries again by itself after 3 to 30 seconds or as soon as
  the browser is online. It has to be open already: there is no offline copy of
  the page itself.
- When the session has run out, it asks to sign in on another tab and then goes on.
- After a crash, what the browser kept is put back and saved. It is deleted from
  the browser once the server has it.
- With the same draft open on two pages the second save is refused
  (`mayReplace`). The page shows where the versions differ and the writer chooses.
- Pressing "Send" twice, or again after an answer that got lost, sends once.

On a shared computer, text that was never saved stays in that browser until its
writer opens the form there again.

### Corrections

A sent form is never changed. Its writer can add up to twenty corrections: another
level or recommendation, with a reason. Both are shown, and the correction has its
date and says that the other forms could be read by then. It cannot be taken back,
only corrected again.

## Hidden until sent

`mayRead` in the domain is the rule: somebody reads the forms about an applicant
when they have sent their own, or have given up writing one. Owners are no
exception. In `app/services/interview_form_service.ts` only `readForms` hands out
forms of others, and it asks that rule.

Until then this is everything somebody learns:

| Where                                             | What                                                                    |
| ------------------------------------------------- | ----------------------------------------------------------------------- |
| The application, the page of the form, their JSON | How many forms are sent                                                 |
| Activity log, also that of the admins             | Who sent a form and when, and who chose to read. Never what a form says |
| Side by side, the file                            | Nothing: back to the page of one's own form                             |
| Lists, shortlist, CSV of the applicants, history  | Nothing                                                                 |
| Public API and webhooks                           | Nothing, also not afterwards                                            |
| Email                                             | There is none                                                           |

- That somebody else has a draft is known to nobody.
- Corrections are not in the activity log. That a colleague changed their mind is more
  than the fact that a form exists. The form itself is the record.

### Reading without a form

Whoever decides about an applicant may not have talked to them. "Read without writing
one" opens the forms, and from then on this person cannot write one about this
applicant. Their draft, if any, is deleted. So nobody writes after having read, which is
what the rule is for. The choice is in the activity log, and the side by side page names
everybody who made it. It can be taken back only while no form was sent, when there was
nothing to read. It holds for one applicant.

What this does not stop: colleagues who tell each other, a team note or rating on the
application, which everybody sees as before, or a second account.

Somebody with the role interviewer writes a form about an applicant given to them, and
never reads those of others, before or after: they see no colleague's opinion anywhere
else either. Their page of the applicant leads to their own form only.

## Side by side

`/employer/applications/:id/forms` shows the recommendations, then every topic with the
model's suggestion (and the team's correction of it) next to what each person said. Topics
are the same when their names are, apart from capitals, spaces and a full stop at the end.
A topic only one side has stands alone. People are in the order in which they began, never
by what they say. There is no average, count of levels or ranking. General interviews are
left out: their topics are about a field and not about the advert.

### Does the model's score influence people?

Yes. A number that was read before pulls one's own judgement towards it. When the scorecard
may be seen is still decided by [scorecards.md](scorecards.md): it is on the application for
everybody who sees the whole of it. Only people with the role
[interviewer](team-roles.md#the-page-of-an-interviewer) never see it. For the others:

- the page of the form does not show the scores. It says that there are some and asks to write first;
- the side by side page says that some may have read them before they wrote. It does not know who did.

So agreement between a person and the model is weak evidence that either is right.

## The file

"Download the forms as CSV" on the side by side page, for those who may read that page: the
sent forms about one applicant, a line per form and topic, in words, with corrections. It has
no drafts and not the model's scores, which mean little without their quotes. Each download is
in the activity log.

There is none for a whole advert, because sorting it by recommendation would be the ranking this
feature avoids. The CSV of the applicants does not mention forms.

## When somebody goes

| What happens                         | Sent forms                            | Drafts                              | The choice to read |
| ------------------------------------ | ------------------------------------- | ----------------------------------- | ------------------ |
| A colleague leaves or is removed     | Stay, with the name                   | Deleted                             | Stays              |
| An admin is no admin any more        | Stay, with the name                   | Deleted by the scheduler            | Stays              |
| A colleague deletes their account    | Stay, by "Former member", as notes do | Deleted                             | Deleted            |
| The candidate deletes their account  | Deleted with corrections              | Deleted. An open page saves nothing | Deleted            |
| Withdrawn, rejected, hired           | Stay, can be corrected                | Stay, can be sent                   | Stays              |
| The advert is a draft and is deleted | Deleted                               | Deleted                             | Deleted            |

Unlike notes, forms do not outlive the candidate's account.

## What the candidate sees

Nothing on a page. The privacy page says that people may write such forms and who reads them. Forms
that were sent are in the file when a candidate [downloads their data](data-export.md), with the
corrections and without the names of the writers. The page of the form tells its writer.

## Routes

All below `/employer`, for people of the company; an applicant of another one is a 404.

| Route                                     | What                                                                                                                                                       |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /jobs/:id/interview-kit`             | The kit                                                                                                                                                    |
| `PUT /jobs/:id/interview-kit`             | `topics[]` with `title`, `lookFor`, `questions[]`                                                                                                          |
| `GET /applications/:id/form`              | One's own form, or what to ask before it is begun                                                                                                          |
| `POST /applications/:id/form`             | Begins it with a copy of the kit                                                                                                                           |
| `POST /applications/:id/form/save`        | JSON: `base`, `version`, `tab`, `content` with `answers[]` (`level`, `note`), `recommendation`, `reason`. 409 with `stored` when another page saved it too |
| `POST /applications/:id/form/send`        | JSON, the same                                                                                                                                             |
| `DELETE /applications/:id/form`           | Deletes the draft                                                                                                                                          |
| `POST /applications/:id/form/corrections` | `topic` (none is the recommendation), `value`, `reason`                                                                                                    |
| `GET /applications/:id/forms`             | Side by side                                                                                                                                               |
| `GET /applications/:id/forms.csv`         | The file                                                                                                                                                   |
| `POST /applications/:id/forms/reading`    | Reads without writing                                                                                                                                      |
| `DELETE /applications/:id/forms/reading`  | Takes that back while nothing was sent                                                                                                                     |

Saving and sending are limited to 600 requests in ten minutes for an account
(`start/limits/interview_kits.ts`).

## Tables

- `interview_kits`: `job_id` (unique), `topics`.
- `interview_forms`: `application_id`, `author_id`, `topics` (the copy), `content`, `version`,
  `saved_from`, `sent_at`. One per person and application.
- `interview_form_corrections`: `form_id`, `topic` (null is the recommendation), `value`, `reason`.
- `interview_form_readers`: `application_id`, `user_id`.

There are no variables for this.

## Building on it

- Anything that shows a form of somebody else goes through `readForms(applicationId, viewer)` and
  takes null for an answer.
- `removeInterviewForms(applicationIds, trx)` belongs to everything that anonymises applications.
- `dropDraftsOfAbsent(companyId)` belongs to every way somebody can leave a company.
