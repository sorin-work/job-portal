# Download my data

A candidate can download everything this site has stored about them: JSON files with names a
person can read, the files they gave us, and a page that says what is where and what is missing.

## How it goes

1. On `/account/export` they enter their password and ask for it.
2. A job of the kind `data_export` writes a ZIP to `STORAGE_PATH/exports`, one at a time in the
   whole app. An email and an item at the bell say that it is ready, or that it failed.
3. They enter the password again and get a link that works for ten minutes, and only for them
   while they are signed in. The email has no link to the file.
4. After three days, or with the account, the file is deleted.

The password is asked for twice because this file is the most that anybody could take away: a
session that somebody left open must not be enough for it. The email also says what to do if it
was somebody else who asked.

| Route                                 | What                                                          |
| ------------------------------------- | ------------------------------------------------------------- |
| `GET /account/export`                 | The page: asking, waiting, downloading                        |
| `POST /account/export`                | `password`: has an archive made                               |
| `POST /account/export/download`       | `password`: leads to the signed link                          |
| `GET /account/export/archive`         | The ZIP, with a valid signature, for its owner; `Range` works |
| `GET /account/export/files/:kind/:id` | From the archive to a file that was too large for it          |

| Limit                          | Value                                       | Where                         |
| ------------------------------ | ------------------------------------------- | ----------------------------- |
| Archives                       | one an hour; one that failed does not count | `app/domain/data_export.ts`   |
| Entering the password          | 10 in 15 minutes per account                | `start/limits/data_export.ts` |
| CVs, recordings, videos inside | 300 MB, and never the last GB of the disk   | `app/domain/data_export.ts`   |
| Kept                           | 3 days                                      | `app/domain/data_export.ts`   |

What does not fit gets a link in the JSON and on the first page. The small files go in first, so
one large video does not keep out the CVs.

`data_exports` has one row per person: `status` (`waiting`, `ready`, `failed`), `file_key`,
`size`, `asked_at`, `ready_at`, `expires_at`. The scheduler deletes what is over, and files
without a row that a worker left when it died. There are no new variables.

The activity log says that somebody asked and that somebody downloaded, and nothing about what
was in it. These entries have an email and an IP address in them and are deleted with the account.

## What is in it

`TABLES` in `app/services/data_export/tables.ts` is the one list: for every table of the database
either where it goes, or a sentence why it stays here. Two tests in
`tests/functional/data_export.spec.ts` read the tables and columns from the database and fail for
what is not in the list. **A migration that adds a table or a column needs a line there.**

```ts
// Not about a candidate, or a secret.
webhooks: leaveOut('Settings of a company.'),

// `user` is the column with the account.
candidate_links: {
  file: 'profile', // which JSON file, from EXPORT_FILES in app/domain/data_export.ts
  list: 'links', // the name the rows stand under
  user: 'user_id',
  columns: { url: 'address', created_at: 'entered_at' },
},

// Hangs on a row of another table in the list. In the same file it is nested in that row,
// in another file it is a list of its own.
application_answers: {
  file: 'applications',
  list: 'answers',
  within: { table: 'applications', by: 'application_id' },
  columns: { question_id: sql('question', '(select ...)'), answer: 'answer' },
},
```

`id` and the column that says whose row it is need no line. Every other column is one of these:

| Entry                   | For                                                                       |
| ----------------------- | ------------------------------------------------------------------------- |
| `'name'`                | as it is, under this name                                                 |
| `leaveOut(reason)`      | stays here; `COLLEAGUE`, `NUMBER`, `WORKINGS` and `SECRET` are usual ones |
| `sql(name, expression)` | something else than the column; the row is `t`, the person `:person`      |
| `made(name, function)`  | JSON of which only a part may go out                                      |
| `file(name, kind)`      | a storage key: the file goes in. Kinds are in `data_export/files.ts`      |

`also` adds what is in no column, such as the title of the advert. `only: { sql, because }` keeps
rows back, such as drafts. `one: true` is for tables with one row at most. A table that goes to
two places is an array of entries. Where neither `user` nor `within` fits, `where` is a condition
in SQL; it has to have `:person` in it.

Then the table gets one `put` in `fillEverything` in
`tests/functional/data_export_everything.ts`: `mark()` around texts that have to be in the archive
and `hide()` around those that must not be (`written()` for what a company wrote, which follows the
switch below). Two people get the same rows, and the test looks for
the texts of one in the whole archive of the other.

## What companies wrote

Notes, ratings, forms about talks that were sent, corrected scores with their reasons and the
reasons for moving somebody on a waiting list are about the candidate, so they are in the
archive, also while an application is open. They have the company, the advert, the date and the
text, and not the name of who wrote them. The boxes in which teams write such things say so.

**`INCLUDES_WHAT_WAS_WRITTEN` in `app/domain/data_export.ts` is the one place to decide
otherwise.** With `false` that file is not made, and the archive, the page, the privacy page and
the hints for teams say that the company can be asked instead.

Three things to know before you run this:

- Notes that are there already were written while the page said that only the company sees them.
- The company answers for its records. The archive says that they are as they were written and
  that corrections are up to the company. It cannot tell whether a note names somebody else.
- Suggested scores follow the rule of [look-again.md](look-again.md): nothing while the company
  is deciding, unless it has let the candidate read them. The archive says so to everybody, and
  not only to those who have scores, because that alone would tell them something.

## What is not in it

The first page of the archive lists it, from `NOT_IN_ARCHIVE`: secrets, drafts, what a company
looked for, hidden tests, other people, the step "reviewing", what is deleted, and what is with
others (a provider of identity checks, a payment provider, the systems of a company).

An offer is in it to the letter, because its hash has to fit. It has the name of who sent it, as
the candidate can read on its page.

## Employers and admins

They cannot download anything here: adverts and applicants belong to the company. Their account
page says what is stored about them and gives the address in `MAIL_FROM` for a request. **Somebody
has to read that mailbox.**

## How it is written

`reader.ts` reads a few rows at a time in one transaction, so that everything is from the same
moment, and `archive.ts` writes one part after the other, so neither the number of applications
nor the size of a video matters for the memory. The ZIP is made by `yazl`: it takes streams, waits
for the disk, and writes archives above 4 GB. All names in it are ours, never those of uploads.
