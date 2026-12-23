# Skill tests

A timed multiple-choice test per skill. A candidate takes it once, and it
counts for every application for a year, if they want to show it. The clock
and the counting are on the server.

With the demo data there are tests for TypeScript and PostgreSQL. Sign in as
`candidate@example.com` and open "Skill tests" on the profile, or as
`admin@example.com` and open `/admin/skill-tests`. Among the applicants of
_Senior Backend Engineer (TypeScript)_, Priya Nair shows a passed test.

## Who learns what

| Result                | The candidate | Companies                                             |
| --------------------- | ------------- | ----------------------------------------------------- |
| Passed and shown      | Everything    | "Test passed" at the skill; the month on applications |
| Passed, not shown     | Everything    | Nothing                                               |
| Not passed or cut off | Everything    | Nothing                                               |

`shownTests` in `app/services/skill_test_service.ts` is the only way out. It
knows passed tests that are valid and shown, and `loadStructuredProfile` adds
their month to the skill as `testPassed`. Applications, the talent pool, the
match score and the reasons for it all read that, and nothing else. A profile
with any other result is byte for byte the profile of somebody who never took
a test; `tests/functional/skill_tests.spec.ts` compares them.

- What the candidate sees of their own match, on adverts and on `/for-you`,
  uses the same data. It is the number a company would see, not a private one.
- A page for companies must never say "no test", "not verified" or "not
  shared". Each of them says something about the person.
- The pages for admins have no results, not even counts: with few candidates a
  count gives away a single one. Nothing is logged, mailed or audited either.
  Whoever can read the database can read the results.
- A candidate can put a shown result on a [page to share](shared-profile.md), with
  a tick of its own. What is not shown to companies cannot be put there.
- A shown result says only that the test was passed, not how many were right.
- An application keeps the copy it was sent with, also when the candidate
  stops showing the result or it runs out.
- A check in the database refuses to show anything but a pass.

A passed test proves little by itself: nobody watches, and somebody else may
have answered. The pages for companies say so next to the badge.

## Taking a test

1. `POST /skill-tests/:id/start` draws the questions and stores a copy of them
   with the attempt. Edits of the bank do not touch a running test.
2. Every tick is saved at once. The browser gets the questions, the answers in
   a random order and whether several are right; never which ones, also not
   afterwards. The result is "7 of 10" without saying which seven.
3. Handing in counts. A question counts when exactly the right answers are
   ticked. Then the copy and the ticks are deleted; the number, the date and
   the ids of the questions stay.

One test can run at a time. Starting needs a confirmed email address.

| Rule                              | Value                     |
| --------------------------------- | ------------------------- |
| After a test that was not passed  | 30 days, then one new try |
| A pass is valid                   | a year                    |
| A pass can be renewed             | in its last 30 days       |
| Answers are taken after the end   | 15 seconds                |
| Starts per account                | 30 a day                  |
| Requests with answers per account | 600 in 10 minutes         |

The first five are in `app/domain/skill_tests.ts`, the limits in
`start/limits/skill_tests.ts`.

A renewal is a result of its own and starts out private. An earlier one that is
shown stays until it runs out, whatever becomes of the renewal.

**Other questions.** Questions the candidate has not had come first. When there
are too few, those from longest ago fill up the test. A bank with twice the
questions of a test is enough for a second try without repeats; the admin page
says when there are fewer.

## More time and breaks

The candidate can choose [more time](adjustments.md) before the start, and
breaks in which the questions are hidden. Nobody else is told.

## When the connection fails

- **Reload**: the same questions, what was ticked, and the clock where it is.
- **Lost for a while**: ticks wait in the browser (`localStorage`) and are sent
  when it is back. The clock goes on, because the server cannot tell a lost
  connection from somebody looking things up.
- **Lost until the end**: what was saved is counted. If that is no pass and
  questions were still open, the try is `interrupted`: it does not count, and
  the candidate can start again at once with other questions. A page that is
  connected hands in by itself at the end, which is how the two are told apart.

Somebody can get a second try by closing the page on purpose. That is why it
works once in 30 days, why the new test has other questions, and why the next
one counts. The alternative was to let a broken connection cost thirty days.

## The question bank

`/admin/skill-tests`, for admins. A test has a skill, a number of questions (5
to 40), minutes (2 to 90) and the percentage to pass (50 to 100). It is offered
when it is switched on and has enough questions.

- The skill is matched by slug, like tags. The spelling of the name can change,
  the skill cannot, because results belong to it.
- Questions can be edited, retired and brought back, not deleted. Code goes
  between backticks, or lines of three backticks.
- Everybody gets the answers in another order, so "all of the above" does not
  work.
- A mistake in a right answer can be corrected for the future only: what people
  ticked is gone.

To import, upload a `.txt` or `.md` file of up to 500 KB:

````markdown
Lines before the first question are notes and are skipped.

## What does this print?

```js
console.log(typeof null)
```

- [x] object
- [ ] null

## Which of these are falsy?

- [x] `0`
- [x] `""`
- [ ] `"0"`
````

A question starts with `## ` and goes on until its first answer; `[x]` marks a
right one. A file with a mistake changes nothing, and the page names the lines.
Questions the test has already, compared by their text, are left as they are.

## Tables

- `skill_tests`: `name`, `slug` (unique, that of the tag), `enabled`,
  `question_count`, `minutes`, `pass_percent`.
- `skill_test_questions`: `prompt`, `options` (a list of `{text, right}`),
  `retired_at`.
- `skill_test_attempts`: `user_id` (deleted with the account), `status`
  (`running`, `passed`, `failed`, `interrupted`), `started_at`, `ends_at`,
  `finished_at`, `question_ids`, `needed`, `correct`, `valid_until`, `shown_at`.
  `questions` and `answers` are there only while it runs. At most one running
  attempt per person.

## Routes

| Route                                                                  | What                       |
| ---------------------------------------------------------------------- | -------------------------- |
| `GET /skill-tests`, `GET /skill-tests/:id`                             | The tests; one of them     |
| `POST /skill-tests/:id/start`                                          | Start, or go on            |
| `POST /skill-tests/attempts/:attemptId/answers`                        | Save ticks (JSON)          |
| `POST /skill-tests/attempts/:attemptId/finish`                         | Save and hand in (JSON)    |
| `PUT /skill-tests/:id/shown`                                           | Show the result, or stop   |
| `GET, POST /admin/skill-tests`                                         | The banks; add one         |
| `GET, PUT /admin/skill-tests/:id`                                      | One bank; change its rules |
| `POST /admin/skill-tests/:id/questions`                                | Add a question             |
| `PUT /admin/skill-tests/:id/questions/:questionId`                     | Edit it                    |
| `POST /admin/skill-tests/:id/questions/:questionId/retire`, `/restore` | Retire it, bring it back   |
| `POST /admin/skill-tests/:id/import`                                   | Import a file              |

The JSON routes take `{ answers: [{ question, choices }] }` with positions
counted from 0 and answer `{ over }`: whether the test has ended.

The scheduler ends tests that nobody came back to. There are no variables to
set.
