# Before the start of a project

Forty people have a place in a [project](projects.md). Before the first day all of them read the
same rules, sign the same text, show that they can do the work and hand in the same paper. The
project has a list with these steps, and the team sees who is where.

"Ready" is worked out from the steps (`progress` in `app/domain/project_start.ts`) and stored
nowhere, so it cannot disagree with them. It starts nothing. A person of the team starts the work.

## Trying it

In the demo data `demo@example.com` has a list of five steps on "Forecasts for a second port",
under "Before the start". Tom Okafor (`tom.okafor@example.com`) is half way, and his document
waits to be checked. `candidate@example.com` gets the same list after saying yes to the offer.

## The steps

There are five kinds, twelve steps at most in a project, and people do them in any order.

| Kind       | What the person does                               | Done when                                               |
| ---------- | -------------------------------------------------- | ------------------------------------------------------- |
| `read`     | Reads a text here and says so                      | They said so for a version that still counts            |
| `sign`     | Ticks "I agree" and types their name               | They signed a version that still counts                 |
| `test`     | Passes a [skill test](skill-tests.md) of this site | They passed, it is valid, and they show it to companies |
| `document` | Hands in a PDF or a picture                        | The company accepted it                                 |
| `todo`     | Something outside this site                        | The person or the company ticked it, as the step says   |

The kind, the test and who ticks cannot be changed later: remove the step and add another one.
For one person the team can say "Not needed", and take that back.

**Signing** is what it is for an [offer](offers.md): a simple electronic acceptance by a tick and
a typed name, for an account with a confirmed email address, and not a qualified electronic
signature. Both sides read that. What was on the page is written once as JSON with everything
around it (`AgreementRecord`), with its SHA-256, and never worked out again. Both sides can print
it and download the record. The form sends the hash of the page, so nobody signs a text that was
changed in the meantime.

**A test** from before the project counts. The company reads "Done" or "Not done yet" and nothing
else. Not taken, running, not passed, passed but not shown and waiting for the next try all look
the same, in the table, on the page of the person and in every number. This comes for free, because
`shownTests` is the only thing the list asks. The person reads on their own page how it is. The
price is that a team cannot see that somebody has to wait thirty days for another try, so the form
of the step says to think of a first day that is far enough away, and the person is told to talk to
the company if that is too late. A result that is hidden again, or runs out after a year, opens the
step again.

**A document** is a PDF, a JPEG or a PNG by its first bytes, whatever the name says, and up to
10 MB. The company accepts it, or refuses it with a reason that the person reads, and they hand in
another one. While nobody has looked at it they can replace it or take it back. It is only ever
downloaded, never opened on the address of the site.

**Never more than needed.** The form of a document step always says not to ask for a passport, an
identity card or a driving licence and points to the [identity check](identity.md), which is there
for that. When the words of a step sound like one of them, it says so once more
(`soundsLikeIdentity`). It is a hint and not a lock, because no list of words is complete. The person
reads on their page that they do not have to show one.

## Changes while people are half way

- **A new step** is for everybody who is not ready. When somebody is ready the form asks whether they
  have to do it too, and does not save without an answer. "No" is stored as "Not needed" for each of them.
- **Another title or text** of a `read` or `sign` step is a new version. When nobody is through with
  the old one, only the new one counts. Otherwise the form asks whether what was signed or read still
  counts. If not, these people have the step again. What was signed stays as it was signed, and a
  new signature is another record.
- **A removed step** takes ticks and documents with it. What was signed stays, under "Everything
  signed", with its title and text.
- Two people of a team who edit the same step: the second is told and saves nothing over the first.
- Whoever had nothing left to do and now has gets one email. Everybody else finds it on the list they are
  working on.

## Who sees what

| Who                         | Sees                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------- |
| Owner, recruiter            | Everything on the list of their company's projects (`projects.manage`), and the files |
| Hiring manager, interviewer | Nothing: 403, and no hint on other pages                                              |
| The person                  | Their own list, what they signed, their own document                                  |
| Other people in the project | Nothing about each other                                                              |

An admin of the board who has a place in a project of the board's own company cannot check or tick
anything for themselves.

The table of the company has one row per person and one narrow column per step, fifty people a page.
"Waiting for us" are people with a document to check, and those who have done their part while the
company has not. The company's own step alone does not put somebody there, or everybody would be
on that list from the first day.

## Starting the work

The last column leads to the form of an [engagement](contractors.md) for whoever is hired. When
somebody is not ready, that form names what is open and **does not forbid it**. An account that is
set up on the first day, or a paper that comes a day late, is a reason to start anyway, and a ban would
only move the start of the work to where this site does not see it. The list stays as it is and goes on.

An engagement needs an application in the stage "Hired". Whoever came from the talent pool without
applying has none, and the page says so.

## What stays when somebody goes

| What happens                                          | Signed texts                                            | Documents                                                     | Read, ticked, not needed |
| ----------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------- | ------------------------ |
| The person gives up the place                         | Stay, for both sides to read                            | Deleted at once                                               | Deleted                  |
| The company takes them out                            | Stay                                                    | Deleted at once                                               | Deleted                  |
| Moves to the waiting list                             | Stay                                                    | Deleted at once                                               | Deleted                  |
| Comes back with a new offer                           | Still count, if the version does                        | Asked for again                                               | Asked for again          |
| Withdraws the application, or is rejected in it       | Stay; the place stays too                               | Stay with the place                                           | Stay                     |
| Deletes the account                                   | Stay with the company for ten years, with name and text | Deleted at once                                               | Deleted                  |
| The step is removed                                   | Stay                                                    | Deleted at once                                               | Deleted                  |
| The document is refused or replaced                   |                                                         | The file is deleted at once, the reason stays                 |                          |
| The document is accepted                              |                                                         | The file is deleted 30 days later, "accepted" stays           |                          |
| The project is closed                                 | Stay                                                    | Stay: whoever has a place goes on                             | Stay                     |
| The project is over (its last day has passed)         | Stay                                                    | The files are deleted by the scheduler, noon UTC the next day | Stay                     |
| The project is cancelled: closed, everybody taken out | Stay                                                    | Deleted at once                                               | Deleted                  |
| The company is suspended                              | Stay                                                    | Stay; nothing can be signed or handed in                      | Stay                     |
| The last person of the company goes                   | Stay                                                    | Deleted by the scheduler                                      | Stay                     |

Nobody is moved from a place straight to the waiting list. They are taken out and offered again, so it is
the same as being taken out.

- Signed texts stay because they are agreements between two sides, like accepted offers, and are kept as long
  after an account is gone (`OFFER_KEEP_YEARS`). A project for which something was signed cannot be deleted.
- Accepted documents stay for 30 days so that the company can put them where it needs them. After that
  the site has no purpose for them. A copy the company made is not in our hands, and the person
  reads that before handing in.
- A document nobody looks at waits as long as the place does. In a project without a last day there is no other
  limit.

## Emails

| Email             | Kind           | To                           | When                                                               |
| ----------------- | -------------- | ---------------------------- | ------------------------------------------------------------------ |
| `start_news`      | `places`       | The person                   | They had nothing left to do and now have; a document was refused   |
| `start_reminder`  | `places`       | The person                   | Something is late, see below                                       |
| `start_documents` | `applications` | Those with `projects.manage` | A document comes in and no other of the project is waiting already |

A reason is only on the page. No email names the person to the company.

**Reminders** go to one person about all their projects together, once a week at most, on a working day
between nine and five in the time zone of their notifications, else of their work preferences, else UTC.
Something is late after a week, and two days after it was asked for when the first day is at most a week away.
Nobody is reminded who waits for the company, or of a test that they cannot take now. After four reminders in a
row without anything done there are no more until something new is asked for: then people have to talk.

## Routes

`start/routes/project_start.ts`. All of the company's need `projects.manage`.

| Route                                                           | What for                                      |
| --------------------------------------------------------------- | --------------------------------------------- |
| `GET /employer/projects/:id/start`                              | The table and the list: `show`, `page`        |
| `POST /employer/projects/:id/start/steps`                       | A new step: `forReady` when somebody is ready |
| `PUT`, `DELETE .../steps/:stepId`                               | Change (`revision`, `again`), remove          |
| `POST .../steps/:stepId/move`                                   | `direction`                                   |
| `GET .../people/:personId`                                      | One person                                    |
| `POST .../people/:personId/steps/:stepId/tick`, `/waive`        | The company's own part; not needed            |
| `GET .../documents/:documentId`                                 | The file                                      |
| `POST .../documents/:documentId/check`                          | `accepted`, `reason`                          |
| `GET .../agreements`, `/:agreementId`, `/:agreementId/record`   | Everything signed, on paper, the record       |
| `GET /project-places/:id/steps/:stepId`                         | For the person: a text or a document          |
| `POST /project-places/:id/steps/:stepId/read`, `/sign`, `/tick` | `revision`; `agree`, `name`, `hash`; `done`   |
| `POST`, `DELETE /project-places/:id/steps/:stepId/document`     | Hand in, take back                            |
| `GET /project-places/:id/documents/:documentId`                 | Their own file                                |
| `GET /project-places/:id/agreements/:agreementId`               | On paper; `/record`                           |

Handing in is limited to 40 files an hour per account, and changing lists to 60 steps an hour per
company. There are no new environment variables.

## Tables

- `project_steps`: the list. `revision` goes up with every change of title or text, `valid_from` is the
  oldest one that still counts, `asked_at` is when it was last asked for.
- `project_step_marks`: `read` with the revision, `ticked`, and `waived` for "Not needed".
- `project_agreements`: what was signed, to the letter. Outlives the step, the place and the account.
- `project_documents`: one per person and step. Another file is another row with another id, so nobody accepts a
  file they have not seen.
- `project_start_reminders`: when somebody was last reminded, and how often in a row without an effect.

Files are in `project-documents` under `STORAGE_PATH`. Everything that changes a list locks the project; what a
person does locks their account first.

## Not built

- The outside provider for signatures of [offers](offers.md) is not used here. It could be
  added the way offers have it, at the price of one request to the provider per person and text.
- Pictures are kept as they were sent, with the place and time a phone may have written into them. Files are
  not checked for viruses, and neither are CVs.
- A step cannot be for some people only, except by saying "Not needed" to the others one by one.
- No email tells the team that somebody is ready; the page of the project has the number.
- Webhooks and the public API know nothing of the list.
