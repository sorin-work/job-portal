# A case to work through

Coding exercises are for developers. A case is the same for everybody else: a
task, documents to read and a time, answered in writing or with a PDF. A person
reads the answer next to a list of what a good one shows and gives a level for
each point. A model may suggest scores with quotes. No application moves by
itself, and there is no number for the whole.

A case takes 15 to 120 minutes. Longer than two hours is work, and work is paid.

## Trying it

In the demo data `candidate@example.com` has an open invitation for "Frontend
Developer (React)", and `demo@example.com` can read what Lena Vogel handed in
for "Product Designer". With `LLM_KIND=fake` the canned model suggests scores.

## Setting it up

`/employer/jobs/:id/case`, one per advert: title, task (Markdown, cleaned like
an advert), minutes, one to eight points, and whether a model may suggest scores,
which is off at first. Then up to five documents, each a PDF or pasted text.
"Try it yourself" shows what a candidate gets and stores nothing, also when the
model is asked about an answer of one's own.

Whoever has started keeps the case as it was. `case_attempts.task` holds a copy,
and documents never change: a removed one gets `removed_at` and is deleted by the
scheduler when no attempt has it any more. `start` locks the case, so the copy
and the documents fit together.

## For the candidate

- **Before the start** the page says what is asked for, how long it takes, who
  reads the answer, whether a model may, and that there is a list. The task, the
  documents and what is on the list are not sent to the browser.
- **The clock** is that of a coding exercise: on the server, with the time from
  `timeFor()`, breaks, and a minute of grace for what is on its way. Five minutes
  and one minute before the end the page says that what is there is handed in.
- **Text** is saved every ten seconds while it changes, and when the tab is
  hidden. The browser keeps it as well, with the server's time, and `laterText`
  decides which one is newer. The end needs no page: the scheduler hands in what
  was saved.
- **A file** is stored as soon as it is chosen and replaces the one before. Text
  and file count the same, and there can be both.
- **When the advert closes** everybody can go on. An application that is
  withdrawn, rejected or hired closes the case; a hidden advert or a suspended
  company puts it on hold.
- Somebody who ran out of time or never came back can be let on by the team, with
  a new clock and what they had.

### Another way

"I would rather show my work in another way" needs no reason and does not touch
the application. The team offers a talk, says that it is in touch, or asks for the
case after all, and is reminded once after three days. Until there is an answer,
somebody who has not started can take it back; the days that passed are added.

## Files

Only PDFs. Office files can carry macros and load things from elsewhere. A PDF is
checked by its first bytes and its size (10 MB), gets a name made up by the app
under `cases/` in `STORAGE_PATH`, and is never opened by the app, except by the
reader process of the CVs (`readPdfText` in `app/services/cv_text.ts`).

`GET /files/case/:kind/:id` needs a signature and asks for the rights at each
opening (`fileToOpen`). It answers 404 in every other case, and always sends a
download with `nosniff` and `no-store`. A candidate gets the documents while
their clock runs, and their own file also afterwards. The team gets an answer
once it is over.

## Reading

Levels are the 1 to 5 of the [scorecards](scorecards.md), or "not enough to say".
They work without a model. The company sees days and never times, breaks or more
time, see [adjustments.md](adjustments.md). The end by the clock is shown, because
the answer may stop in the middle. Levels and suggestions are on the page of the
answer only: not in lists, the CSV, the API or webhooks.

An interviewer sees nothing of a case. Hiring managers see those of their adverts.

### Suggestions

`app/services/case_reading.ts` uses the scorer of the interviews
(`scoreInterview`) with instructions of its own (`app/domain/case_prompt.ts`), so
quotes, gaps and scores follow the same rules: a quote has to be in the answer
word for word, and without one there is no score. One call per point, with the
purpose `scoring`, on the company's own model if it has one.

- Only if the candidate was told before the start (`told_of_model`) and the switch
  is still on.
- The model gets the task, the documents that are text, the point and the answer,
  with name, email and phone taken out. It gets nothing about time or breaks.
- The text of a file is read in the background job and not stored. If it cannot
  be read, or is longer than a model gets, nothing is suggested at all, and the
  page says why. That is no reason against the answer.
- People's levels are in a table of their own, so asking again never touches them.
- The scheduler queues what is due, at most 20 a round, and tries again like the
  scorecards do.

## Tables

| Table              | What is in it                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `written_cases`    | The case of an advert: `title`, `text`, `minutes`, `points`, `suggests_scores`, `enabled`                                    |
| `case_documents`   | Its documents: `kind` (`pdf`, `text`), `body` or `file_key`, `removed_at`                                                    |
| `case_attempts`    | One per application: status, clock, `task` as it was, `answer`, the file, `told_of_model`, `way_answer`                      |
| `case_suggestions` | What a model suggests: `points`, `model`, `connection_name`, `instructions` (version), `about_finished_at`, tries, `problem` |
| `case_levels`      | What people say: `point`, `level`, `reason`, `given_by_id`, `given_at`                                                       |

Deleting an account deletes the attempt with everything about it and its file.
Deleting a draft advert deletes the case and all files. The scheduler deletes
files without a row after a day.

## Routes

| Method and path                                               | Who                  | What                                                          |
| ------------------------------------------------------------- | -------------------- | ------------------------------------------------------------- |
| `GET /cases/:id`                                              | Candidate            | The case                                                      |
| `POST /cases/:id/start`, `/resume`                            | Candidate            | Starts the clock: `consent`, `terms`, `modelReads`, more time |
| `POST /cases/:id/save`                                        | Candidate            | JSON; answers whether the text was taken                      |
| `POST`, `DELETE /cases/:id/file`                              | Candidate            | The PDF                                                       |
| `POST /cases/:id/break`, `/back`                              | Candidate            | A break, with the text; ends it                               |
| `POST /cases/:id/hand-in`                                     | Candidate            | The end                                                       |
| `POST /cases/:id/decline`, `/take-back`                       | Candidate            | Another way; the case after all                               |
| `GET`, `PUT /employer/jobs/:id/case`                          | `adverts.edit`       | The case of an advert                                         |
| `POST /employer/jobs/:id/case/documents`                      | `adverts.edit`       | Adds a document; `DELETE …/:document` removes one             |
| `GET`, `POST /employer/jobs/:id/case/trial`                   | `adverts.edit`       | A trial; JSON for one point                                   |
| `GET /employer/applications/:id/case`                         | `applicants.whole`   | The answer                                                    |
| `POST /employer/applications/:id/case`                        | `applicants.decide`  | Sends it, or lets somebody continue                           |
| `POST /employer/applications/:id/case/way`                    | `applicants.decide`  | Answers a wish for another way                                |
| `POST /employer/applications/:id/case/suggestions`            | `applicants.decide`  | Asks the model now or again                                   |
| `PUT`, `DELETE /employer/applications/:id/case/points/:point` | `applicants.decide`  | A level                                                       |
| `GET /files/case/:kind/:id`                                   | Signed, rights asked | `document` or `answer`                                        |

There are no variables of its own.

## Not done

- **[Looking again](look-again.md) does not cover cases.** It should: a case with
  suggestions is judged like an interview. The request, its page and its emails
  hang on `interviews`, so it is a change of its own. Until then the candidate's
  page says that suggestions are not shown there and that the company can be asked.
- One case per advert, and no other kinds of files.
- Files are not scanned for viruses. They are downloads for people who know that
  an applicant sent them.
