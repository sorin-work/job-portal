# Suggestions from GitHub and LinkedIn

Two more sources next to the [CV](cv-import.md): the public repositories of a
GitHub account, and the ZIP file with their own data that members download at
LinkedIn. Both end on the page that the CV has: the candidate ticks and edits,
and only then something is saved. No language model is involved.

**None of this was ever run against GitHub or with a real file from LinkedIn.**
The GitHub part is written after its public documentation and tested against a
stand-in on the same machine (`tests/github_stand_in.ts`). LinkedIn documents
which files there are but not their columns; the names used here are the ones
commonly seen in exports. See [what to try first](#what-to-try-first).

## Setting up GitHub

Off unless both variables are set. LinkedIn needs nothing.

| Variable               | Default                  | What                                   |
| ---------------------- | ------------------------ | -------------------------------------- |
| `GITHUB_CLIENT_ID`     | (none)                   | Of the OAuth app                       |
| `GITHUB_CLIENT_SECRET` | (none)                   | Of the OAuth app                       |
| `GITHUB_URL`           | `https://github.com`     | For a GitHub Enterprise Server or test |
| `GITHUB_API_URL`       | `https://api.github.com` | Likewise, `https://<host>/api/v3`      |

Create an **OAuth app** at GitHub (Settings, Developer settings, OAuth Apps;
not a GitHub App) with the callback address
`<APP_URL>/profile/github/callback`. The worker needs the variables as well as
the web process; the compose file passes them to both.

## How a connection runs

1. `POST /profile/github/connect` puts a random `state`, a PKCE verifier, the
   time and the id of the user into the session, which is an encrypted cookie,
   and sends the browser to GitHub. No scope is asked for: that is read access
   to public data. GitHub shows its account picker.
2. GitHub sends the browser to `/profile/github/callback` with a code. It
   counts only if the `state` is the one in this session, for the user who is
   signed in now, at most ten minutes old. Otherwise nothing happens. So a link
   prepared by somebody else cannot put their GitHub account on your profile,
   nor yours on theirs; the code is worthless without the verifier, too.
3. The code and the verifier go into a job, encrypted and valid for ten
   minutes. A [worker](background-jobs.md) trades them for a token, reads, and
   deletes the authorisation at GitHub. Then the suggestions appear.

**The token is never stored.** It exists in the memory of the worker for some
seconds. There is nothing to refresh, revoke or steal later; to bring a profile
up to date the candidate connects again. If GitHub does not confirm the
deletion after two tries, the page says so and where to do it by hand. If the
worker dies in between, the code is used up and the candidate is asked to
connect again; the lost token stays valid at GitHub, unknown to anybody, until
the next connection or the candidate removes it.

At most 1 + 5 + 100 reading requests are made (`GET /user`,
`/users/{login}/repos`, `/repos/{login}/{name}/languages`), four at a time, with
`X-GitHub-Api-Version: 2026-03-10`. A failed one is made once more. They count
towards the candidate's own 5,000 an hour. A token withdrawn in the middle, a
rate limit or an outage ends the reading with a message; nothing partial is
shown. A single repository that GitHub refuses (renamed, blocked) is left out
and counted.

## What is made of the repositories

Bytes per language are a poor measure of skill: generated code outweighs careful
work, and they do not say who wrote it. `app/domain/github_profile.ts` therefore
uses them only to decide what to name and what to tick:

- Forks, mirrors and empty repositories do not count. Archived ones do. The list
  has only repositories of the account itself: those of organisations are
  missing, and the page says so. Of more than 100, the latest changed are read.
- A language is suggested with at least 5% of a repository. It is ticked when it
  is the main language of one that has more than a trace of code.
- **Level and years are always empty.** Next to the skill stands the evidence:
  in how many repositories, which, with what share, when the first was created
  and when the last was changed. The evidence is for the candidate and is
  deleted with the suggestions.
- Not read or not used: code, commits, stars, name, email, biography.
  Projects are not suggested, because a profile has no place for them.

## Links, and what "confirmed" claims

The address of the account and the website named on it can be put on the
profile. They are never ticked beforehand: a link can tie a pseudonym to a name.

A link is part of the copy a company gets with an application, and is never
shown in the talent pool, where people have no name. The GitHub link says
"confirmed in Dec 2026". That claims exactly one thing: whoever used this profile
could sign in to that GitHub account in that month. It does not say who wrote
the code, that it is the candidate's only account, or that the name still belongs
to the same account: GitHub lets others take a name that was given up, which is
why the month is shown. A website is shown as "not checked".

One GitHub account confirms one profile (`github_id` is unique). Connecting it to
a second one is allowed, for people who start a new account here. The page says
that it is confirmed elsewhere, without saying where; when it is saved, the other
profile keeps its link and loses the confirmation. Whoever sees that message has
just signed in to the GitHub account.

What comes from the page is only which links were ticked. Address, number and
time are taken from what the worker stored.

## The file from LinkedIn

There is no scraping and no call to LinkedIn. The candidate asks for the archive
there ("Download your data", also "Get a copy of your data") and uploads it.

- The request is read into memory, 15 MB at most, and never written to the disk;
  the body parser is told to leave the route alone in `config/bodyparser.ts`.
- **Only `Profile.csv`, `Positions.csv`, `Education.csv` and `Skills.csv` are
  unpacked.** Messages, connections and contacts of other people stay packed. Of
  `Profile.csv`, headline, summary and location are used; birth date and address
  are not.
- Columns are found by name, in any order and after up to 20 lines of notes. A
  file with other columns, in another language or another encoding than UTF-8
  gives no suggestions, and the page names the columns it found.
- Dates such as `Mar 2021` (in 24 languages) and `2014` are understood. `3/4/2021`
  could be two dates and stays empty. No end means "still there" only when the
  file has the column for it.
- A line with more cells than the header is left out instead of shifted.

### Reading a ZIP from a stranger

`app/services/zip_reader.ts` is about 150 lines on top of Node's zlib. The usual
libraries unpack whole archives, know formats that are not needed here, and leave
limits to the caller. This one needs names, four small files and refusals:

| Attack                                 | Answer                                                         |
| -------------------------------------- | -------------------------------------------------------------- |
| Bombs                                  | zlib stops at 2 MB a file while unpacking, whatever is claimed |
| Overlapping entries, thousands of them | Only four are unpacked; at most 2,000 entries, 1 MB of names   |
| Paths such as `../../etc`              | No name is ever used as a path                                 |
| Archives in archives                   | Not opened                                                     |
| Encrypted, ZIP64, several disks        | Refused                                                        |
| Two files of one name, or two names    | Refused, instead of picking one                                |
| Cut or changed data                    | Size and CRC-32 have to be right                               |

`app/domain/csv_reader.ts` reads CSV with quotes, line breaks in cells, a byte
order mark and any line ends, up to 5,000 rows.

## Text from outside

Names, headlines and descriptions from both are data. Control characters and
invisible ones are removed, lengths are cut, and links have to be `http` or
`https` without a user name. What is saved is an ordinary profile entry: should a
prompt ever include it, it goes through `untrusted()` like everything candidates
write ([llm.md](llm.md)).

## Routes

For candidates only.

| Method | Path                       | What                                                           |
| ------ | -------------------------- | -------------------------------------------------------------- |
| GET    | `/profile/github`          | What is read, the wait, and the suggestions                    |
| POST   | `/profile/github/connect`  | Go to GitHub; ten an hour                                      |
| GET    | `/profile/github/callback` | Back from GitHub: `code` and `state`                           |
| PUT    | `/profile/github`          | Save like the CV import, and `links`: keys such as `["link0"]` |
| DELETE | `/profile/github`          | Throw the suggestions away                                     |
| GET    | `/profile/linkedin`        | How to get the file, and the suggestions                       |
| POST   | `/profile/linkedin`        | Upload (field `archive`); twenty an hour                       |
| PUT    | `/profile/linkedin`        | Save                                                           |
| DELETE | `/profile/linkedin`        | Throw the suggestions away                                     |
| DELETE | `/profile/links/:id`       | Take a link off the profile                                    |

## Tables

- `cv_imports` has a `source` and one row per person and source, so suggestions
  from three places can wait next to each other. They go when they are saved or
  thrown away, after seven days, and with the account.
- `candidate_links`: `user_id`, `url`, and for a confirmed GitHub account
  `github_id` and `confirmed_at`. Deleted with the account. At most ten.
- `source` of skills, jobs and courses may be `github` or `linkedin`.

## What to try first

With a real OAuth app:

1. Connect, and see that GitHub asks for public data only and that the
   suggestions appear.
2. Look at Settings, Applications, Authorized OAuth Apps at GitHub: the app must
   not be listed any more. If the page says it could not end the access, look for
   the status in the log of the worker.
3. Say no at GitHub, and connect with an account without repositories.
4. If it says that GitHub does not accept this site, the log has the code:
   `incorrect_client_credentials` or `redirect_uri_mismatch`.

With a real file from LinkedIn: upload it and compare. If a file "has other
columns than we know", the names go into `app/domain/linkedin_export.ts`.
