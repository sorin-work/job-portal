# Questions about an advert

"Is this remote from Spain?" is a reason not to apply when nobody answers. On
the page of an advert there is a box to ask. A model looks for the answer in
the advert and shows it with the sentence it comes from. What the advert does
not say can go to the team, and the team can put its answer on the advert for
everybody.

## Trying it

```bash
LLM_KIND=fake LLM_MODEL=fake npm run dev
```

Open "Senior Backend Engineer (TypeScript)" without signing in and ask
something. It has an answer of the team already. As `candidate@example.com`
send a question to the team. As `demo@example.com` open the applicants of the
advert and then "Questions". The canned model knows no language: it shows the
sentence that shares the most words with the question.

There is nothing to set up. Without a model the box is there as well, and every
question goes to the team.

## Who can do what

| Who                                    | Read published answers | Ask the model | Ask the team |
| -------------------------------------- | ---------------------- | ------------- | ------------ |
| Anybody, without an account            | yes                    | yes           | no           |
| Candidate, address not confirmed       | yes                    | yes           | no           |
| Candidate with a confirmed address     | yes                    | yes           | yes          |
| Employers and admins                   | yes                    | yes           | no           |
| Owner, recruiter, manager with the job | and answers questions  |               |              |

Asking the team needs an account because the answer has to go somewhere, and
because every question is an email to a whole team.

Answering needs the right `adverts.edit`. Interviewers do not see the page, and
hiring managers only that of the adverts they were given.

While an advert is hidden or its company suspended, nobody can read, ask or
answer. When it is closed or has run out, its page still shows what was
published, and nobody can ask.

## What the model may say

The model gets a list of facts of the advert (title, company, place, kind of
work, level, pay if stated, skills, last day), its text, the text about the
company, and the answers that stand on the advert. All of that is on public
pages. Comments in the Markdown are not in it, because the text is made from
the page and not from what was typed. The question comes last, without the
name and phone number of whoever is signed in and without email addresses.

What comes back is a topic, an answer and a quote. The app decides what is
shown (`checkAnswer` in `app/domain/advert_answers.ts`):

- **No quote, no answer.** The quote has to stand in one of the texts
  (`app/domain/quotes.ts`). If not, the page says "The advert does not say".
- **The whole sentence is shown**, not the part the model picked. "We do not
  offer visa sponsorship" cannot become "offer visa sponsorship". An item of a
  list comes with the line above the list.
- **The model's words are shown only if they add nothing.** They are dropped,
  and the sentence stands alone, when they speak as the company ("we"), promise
  something, or have a number, an address or a link that is not in the quote.
- **Pay is the sentence of the page or nothing**, never the model's words. The
  sentence has to be about pay.
- **Chances and other applicants** are recognised before a model is asked, in
  English, German, French, Spanish and a few others, and answered with a fixed
  text. If the words are not recognised, the model has to say what the question
  is about, and only "job" and "pay" are shown.

The page says that an AI model found it and that the advert counts. Everything
is plain text.

**What this cannot do.** It proves that the sentence is there, not that it
answers the question. A model can pick a sentence that is beside the point, and
whoever reads it sees that sentence. An instruction in the advert or in the
question can at most make it pick another sentence of the same page: nothing
else gets through, and nothing that is not public is in the prompt. The lists
of words for promises and chances are not complete.

## What it can cost

The company of the advert pays, through its own model if it has one, else
within its budget ([llm-usage.md](llm-usage.md)). Strangers cause the calls, so
there are these limits, and each holds when the ones before are got around:

| Limit                            | How many                    |
| -------------------------------- | --------------------------- |
| Network address, all adverts     | 10 an hour, 20 a day        |
| Advert                           | 60 calls a day              |
| Company                          | 100 calls a day             |
| Share of the budget of the month | a quarter                   |
| Length of a question             | 300 characters              |
| Length of an answer              | 500 tokens and the thinking |

The first three are in `start/limits/advert_questions.ts`; `BUDGET_SHARE` is in `app/domain/advert_questions.ts`. An IPv6 network (/64)
counts as one address. Behind a proxy that the app does not trust, all visitors
share the address of the proxy and with it 20 questions a day; set up the
trusted proxies then.

The same question about the same advert costs nothing the second time: the
answer is kept until the advert, the text about the company, the published
answers or the rules change. "The advert does not say" is kept as well.

**At most, for one question**: the longest advert, company text and 20
published answers are about 50,000 characters, so 13,000 tokens. The answer has
500 tokens and up to 4,000 for thinking. At $1 and $5 per million tokens that
is about 3.5 cents, and with every retry and correction (four requests) about
14 cents. A usual advert with a model that does not think costs a quarter of a
cent. So 100 calls in a day are about 25 cents, and 14 dollars if everything
goes wrong at once, which the quarter of the budget stops unless the company
has none. A company's own model has no budget, only the limits per day.

When a limit is reached or the model fails, the page says that there is no
automatic answer right now, not why, and offers the team.

The team can switch the model off for an advert on the page "Questions".

## The team's side

`/employer/jobs/:id/questions`, linked from the applicants of the advert.

- One question is one message at the bell and by email to those who have the
  advert, under "adverts" in the choices of [notifications.md](notifications.md).
- Nobody reads who asked. The page, the email, the log and the application, if
  there is one later, do not have it. The question is stored without the name,
  phone number and email address of the asker, as far as they are recognised,
  and shown with the day and not the time. Somebody who writes "I am the one
  you met yesterday" gives themselves away; the form says to leave such things
  out.
- An answer goes to the asker by email and to their bell. With a tick, question
  and answer also stand on the advert, and the question can be reworded.
- A question can be set aside. The asker sees that on the page and gets no
  email.
- What stands on the advert can be changed and taken off. The asker keeps the
  answer they were given.
- An advert has at most 20 published answers and 50 open questions, and one
  person at most 3 open ones on it and 10 new ones a day.
- The log has who answered, set aside, changed, removed or switched, without
  the texts.

Questions that wait when an advert closes or runs out end without an answer,
also if it is published again. The scheduler does that within minutes; a hidden advert that
still runs keeps its questions.

Published answers are part of the advert: the report form of the advert is for
them too, and hiding the advert hides them.

**Not in there**: a copy of an advert starts without published answers, because
they may not be true for it; the switch for the model is copied. The public API,
the list for other sites and the data for search engines do not have them. An
answer cannot be published later if the tick was forgotten, and the team cannot
write a question of its own; both can go into the text of the advert.

## Routes

| Route                                                     | Who                   | What                                              |
| --------------------------------------------------------- | --------------------- | ------------------------------------------------- |
| `POST /jobs/:ref/ask`                                     | anybody               | JSON: `said`, `not_said`, `untold`, `unavailable` |
| `POST /jobs/:ref/questions`                               | candidates, confirmed | Sends a question to the team                      |
| `DELETE /jobs/:ref/questions/:id`                         | the asker             | Takes it back                                     |
| `GET /employer/jobs/:id/questions`                        | `adverts.edit`        | The page of the team                              |
| `PUT /employer/jobs/:id/questions/ai`                     | `adverts.edit`        | `on`: whether a model answers                     |
| `POST /employer/jobs/:id/questions/:questionId/answer`    | `adverts.edit`        | `answer`, `publish`, `question`                   |
| `POST /employer/jobs/:id/questions/:questionId/set-aside` | `adverts.edit`        |                                                   |
| `PUT /employer/jobs/:id/answers/:answerId`                | `adverts.edit`        | Changes what stands on the advert                 |
| `DELETE /employer/jobs/:id/answers/:answerId`             | `adverts.edit`        | Takes it off                                      |

## Data

`jobs.ai_answers`: whether a model may answer, true by default.

`advert_questions`, what people asked a team:

| Column                                    | What                                                        |
| ----------------------------------------- | ----------------------------------------------------------- |
| `job_id`, `asker_id`                      | The rows go with the account. `asker_id` is on no team page |
| `question`, `asked_at`                    | Without the asker's details                                 |
| `answer`, `answered_at`, `answered_by_id` | What the asker was told                                     |
| `published_answer_id`                     | What stands on the advert since                             |
| `set_aside_at`, `ended_at`                | At most one of these and `answered_at`                      |

They are deleted 180 days after they were answered, set aside or ended.

`published_answers` (`job_id`, `question`, `answer`): what stands on the advert.
No link to a person.

`machine_answers`: answers of the model that can be used again. `question_hash`
and `texts_hash` stand for the question and for all that the model read;
`source`, `quote` and `answer` are empty when the advert does not say; `model`
is its name. They are deleted when the advert stops running.

## Where the code is

| What                                   | Where                                                                                  |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| Limits and words shared with the page  | `app/domain/advert_questions.ts`                                                       |
| What may be shown of an answer         | `app/domain/advert_answers.ts`                                                         |
| What the model gets, asking it         | `app/services/advert_answer_service.ts`                                                |
| Asking the team, answering, publishing | `app/services/advert_question_service.ts`                                              |
| What each side sees                    | `app/presenters/advert_question_presenter.ts`                                          |
| The box, and the page of the team      | `inertia/components/advert_questions.tsx`, `inertia/pages/employer/jobs/questions.tsx` |

`ANSWER_RULES` is the version of the instructions and of the checks. Raise it
when either changes, and stored answers are made again.
