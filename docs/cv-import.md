# Filling in the profile from the CV

A candidate who has uploaded a CV can have a language model read it. The
model suggests a headline, location, summary, skills, jobs and education;
the candidate ticks and edits, and only then something is saved. It needs a
model for the purpose `cv_import` (see [llm.md](llm.md)); without one it is
hidden and its routes refuse.

## What happens

1. `POST /profile/cv-import` adds a row to `cv_imports` and a job, and answers
   at once. A worker does the rest, outside any transaction
   ([background-jobs.md](background-jobs.md)). While other CVs are read first,
   the page says that this one waits for its turn.
2. The text is taken out of the PDF on our side. A file without text, such as
   a scan, ends here and is never sent to a model.
3. Lines about age, nationality, gender, family and faith are taken out, and
   the text goes to the model.
4. The answer is cleaned, checked against the text and stored as suggestions.
   The page asks every two seconds how far it is.
5. `PUT /profile/cv-import` saves what was ticked, all or nothing, through
   `profile_service` with `source: 'cv'`, and deletes the suggestions.

A second click while a CV is being read changes nothing and costs nothing.
Starting needs a confirmed email and is limited to ten times a day.

If the worker stops in the middle, another one starts over within two minutes.
If that fails as well, the page says that it was interrupted and offers to
start again. An error of the model is shown at once and not tried again by
itself: the candidate is waiting and can decide.

## Reading a PDF

PDFs come from strangers, so [unpdf](https://github.com/unjs/unpdf) (Mozilla's
pdf.js in one package without dependencies) runs in a process of its own,
`app/services/pdf_reader.mjs`. It gets the file on stdin, an empty environment
and these limits (`PDF_LIMITS` in `app/services/cv_text.ts`):

| Limit             | Value       |
| ----------------- | ----------- |
| Pages             | 15          |
| Characters        | 40,000      |
| Time              | 20 seconds  |
| Memory            | 512 MB      |
| Files at one time | 2 a process |

The memory limit matters: 2 KB of PDF can unpack to gigabytes. It is read
from `/proc`, so on a Mac only the time limit holds.

`app/domain/cv_text.ts` puts the pieces of text into reading order. Columns
are read one after the other, except a column of dates, which stays next to
its jobs. Text off the page or too small to read is dropped.

What does not work: scans (no text recognition), Chinese, Japanese and Korean
files that rely on character maps outside the file, and white text on white,
which looks like any other text from here.

## Checking the answer

`app/domain/cv_answer.ts` takes what fits and drops the rest entry by entry.

- **Invention.** A skill that does not stand in the text is dropped. So is a
  job or a course of which nothing does. If only the company or the school is
  missing, the entry is marked and not ticked. Years have to be in the text
  as well. How many were dropped is shown.
- **Dates** in 24 languages, as ranges, as years only, "present" and "since"
  (`app/domain/cv_dates.ts`). Years without months become January to December,
  with a note. What cannot be read stays empty for the candidate to fill in.
- **Hidden instructions.** The text goes in as untrusted, and the answer has
  no field but those of a profile. What is left is a wrong suggestion, which
  the candidate would have to accept.

## Comparing with the profile

`reviewSuggestions` in `app/domain/cv_import.ts` finds the same skill by its
tag, the same job by company and start (or title and time), the same course by
school and year or degree. A tick is set for what is new or fills a gap. It is
not set for what would replace something, nor for an entry with something
missing. An empty end of a job counts as something the candidate said.

## What is kept

One row per candidate and source in `cv_imports`, for the candidate only:
`source` (`cv`, or `github` and `linkedin`, see
[profile-sources.md](profile-sources.md)), `status`
(`reading`, `asking`, `ready`, `failed`), `error`, `suggestions` and `cut`
(the CV was longer than what is read). The text of the CV is not stored. The
row goes when the suggestions are saved or thrown away, with the CV, with the
account, and by the scheduler after seven days.

## Trying it without a model

`LLM_KIND=fake` answers with what is in the CVs of the demo candidates
(`database/demo/cv_data.ts`). `candidate@example.com` has a profile already
and shows changes, `lena.vogel@example.com` starts without skills and jobs.
A demo database from before this feature has CVs without enough text; seed a
fresh one.
