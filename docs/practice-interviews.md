# Practice interviews

So that the first interview with a machine is not the one that counts: a
candidate picks a topic, answers three questions of the same interviewer that
holds the [written interviews](interviews.md), and reads after each answer what
was clear in it and what was missing. No company learns of it.

The page is `/practice-interview`. An invitation to an interview that has not
started, the page of general interviews and the profile lead there with one line
each, where there is a model for it.

## Trying it

```bash
LLM_KIND=fake LLM_MODEL=fake npm run dev
```

As `candidate@example.com` open the profile and take a practice interview. The
canned remarks depend on the length of the answer only.

## Nothing is stored

Questions, answers and remarks are in no table, log, job, error report, audit
log or cookie. The calls to the models are counted like all others, and
`llm_calls` has no column for a text or a person. A test takes a whole practice
and then looks through every table, and through the log.

The conversation lives in the state of the page, not even in the browser's
storage, so a reload loses it. The page says so before the start, and the browser
asks before a reload.

**How it gets back to the server.** With every question the page gets a _seal_:
the topic and the conversation so far, encrypted and signed with `APP_KEY`. It
sends the seal back with the next answer. That was chosen over

- the session, which is a cookie and holds about 4 KB; one answer may have 4,000
  characters;
- a conversation in plain text, as the trial run of an employer sends it: the
  page could then change a question or an earlier answer, and have the model go on
  from words it never wrote;
- memory of the server, which a restart or a second server does not share.

A seal is for one account and works for three hours. With three answers of full
length in a wide script it stays well below the limit of 1 MB for a request.

Whoever runs the model gets the text, as with every use of a model, and may keep
it. The page says that too.

## The limit

`PRACTICE_PER_MONTH` practices per candidate and calendar month (UTC), three
unless the operator says otherwise. 0 switches them off.

- One counts from its start. The start locks the candidate's row, counts and
  adds a row in one transaction before the model is asked, so two tabs cannot
  both have the last one. No lock is held while a model works.
- Without a model, or with the budget used up, the page says so, and nothing is
  counted.
- When the model fails before the first question, or the page is gone by then,
  the row is deleted. When it fails later, the practice does not count any more,
  and the answer stays in the box for another try. If that works it counts again,
  provided there still is one left.
- What a candidate writes can make a model refuse or send nonsense. Such a
  failure gives the practice back three times a month at most; a bad last answer
  would otherwise be a way around the limit. Timeouts, a server that is down and
  the like always give it back.
- One practice may ask twelve times. An old seal could otherwise be sent
  back with new answers for ever.
- Rate limits hold what the month does not count: 10 starts a day and 30 answers
  an hour per account.

If the app itself is stopped in the middle of a request, the practice stays
counted.

## What it costs, and who pays

The site, because there is no company behind it. The calls have the purpose
`practice` ("Practice interviews"), so an admin can choose a model for it on
`/admin/llm` and sees the costs on `/admin/usage`. It never goes to a company's
own model.

A practice is six calls: three questions and three remarks. The remarks on an
answer and the next question are asked for at the same time, so there is one wait
per answer.

`PRACTICE_BUDGET` is an amount in US dollars for all practices of a month
together, empty for none. Like the budget of a company it is a point at
which nothing new begins, not a ceiling: practices that have begun go on. It
needs a model with prices and a server that counts tokens, see
[llm-usage.md](llm-usage.md).

| Variable             | Default    |                                             |
| -------------------- | ---------- | ------------------------------------------- |
| `PRACTICE_PER_MONTH` | `3`        | Per candidate and month; 0 switches it off  |
| `PRACTICE_BUDGET`    | (no limit) | US dollars a month for all of them together |

## What the models are told

**The interviewer** has the rules of the real interviews
(`app/domain/interview_prompt.ts`), word for word, and so says nothing about how
the candidate is doing. All three questions are about the one topic; the second
and third go on from the answers.

**The remarks** come from a prompt of their own (`app/domain/practice_prompt.ts`):
about the answer and not the person, no score, nothing about language, no hint
about a real interview. A model may do it all the same. `cleanRemark()` therefore
drops every sentence with something like "4 out of 5", with a number that is
nowhere in the conversation, or with words about scores, language skills or
getting a job that the conversation does not have. The words are English, the
numbers work in any language, and it is a net and not a guarantee.

Answers are fenced with `untrusted()` in both. Neither gets the candidate's name,
CV or profile, and neither gets "what a good answer shows" of a guide: the remarks
would give it away.

**The topics** are the titles from the [general interviews](general-interviews.md)
that are switched on, and otherwise those an admin would start from. No guide has
to be saved for practising. "Any kind of work" is for everybody else.

## Differences from a real interview

- 15 minutes for the answers, on a clock that only the page keeps. Nothing hangs
  on it.
- Always three questions on one topic, whether an answer was vague or not.
- Answers are typed. A question can be read aloud with a voice of the browser.
  Speaking is left out: a [spoken answer](spoken-interviews.md) belongs to a stored
  interview, and its recording is kept as a file until it is written down.
- Nothing is noted about how an answer is written.

## How it is built

| Route                              | Who                          | What                              |
| ---------------------------------- | ---------------------------- | --------------------------------- |
| `GET /practice-interview`          | Candidate                    | The page                          |
| `POST /practice-interview`         | Candidate, confirmed address | Starts one: `field`, `topic`      |
| `POST /practice-interview/answers` | Candidate, confirmed address | `seal`, `answer`, `last`: remarks |

The two POST routes answer with JSON: the question with its seal, or
`{ remarks, next }`, and `left`. 409 is a refusal, 503 a model that failed; both
have an `error` that can be shown.

`practice_interviews` has `user_id`, `counts` (false once a model failed in it),
`requests` (how often it asked) and `created_at`, and nothing else. The scheduler
deletes the rows of months that are over; the others go with the account.

`practiceOffered()` in `app/services/practice_interview_service.ts` says whether
to show a link, and `inertia/components/practice_link.tsx` is that link.
