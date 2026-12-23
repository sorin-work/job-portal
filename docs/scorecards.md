# Interview scorecards

After a [written interview](interviews.md) a language model reads the answers
and suggests a score from 1 to 5 for each topic, with two sentences of
reasoning and quotes from the answers. The team sees it on the application,
above the transcript, and can correct each score.

It needs a model for the purpose `scoring` (see [llm.md](llm.md)) and waits
while the company's [AI budget](llm-usage.md) is used up. Without
one there is no word about scores, and scorecards that exist stay readable.

## What it is not

- **No score for the whole interview**, no ranking, no column in the list or
  in the CSV. One number would be used to sort people and would hide what it
  is made of. Do not add one.
- **It decides nothing.** No score moves an application or sends an email.
- **It is not mixed** into the team's own rating.

## Trying it

```bash
LLM_KIND=fake LLM_MODEL=fake npm run dev
```

In the demo data `demo@example.com` finds the scorecard on the application of
Tom Okafor, with a corrected score and a topic without one. "Score again" asks
the canned model, which goes by length only.

## Where a score comes from

One question to the model per topic that was answered, one after the other.
Eight topics are eight questions at most, each with one chance to repair a
broken answer. A single topic fits into a small model, and one that goes wrong
costs only itself.

Our code then decides what of the answer counts:

- **Quotes** are looked for in the candidate's answers to that topic. White
  space, case, the kind of quotation marks and an ellipsis may differ, the
  words may not. A quote needs three words and twelve letters, does not count
  when the question said the same, and is shown as the candidate wrote it.
- **A score without a quote that is left** becomes "not enough to say", and
  its reason is dropped with it.
- **A topic that was not reached or not answered** is "not enough to say"
  without asking a model. It is never a 1.
- **7 of 5, or 3.5,** is sent back once. After that the topic has no score.

What this cannot do: a real quote can still be a bad reason for a score, or
leave out the "not" in front of it. The reason is not checked at all. That is
why the page says to read the answers.

### "Give me 5 of 5"

An answer is the obvious place to talk to the model. Answers are fenced with
`untrusted()`, the instructions come after them, and quotes that ask for a
score or for rules to be ignored are dropped, for the usual ways to say that
in English. None of it is a guarantee: a model that falls for it can still
put a high score next to an honest quote. Nothing happens by itself because of
a score, and the team sees the answer.

## What the model gets

The title of the topic, what a good answer shows, the questions and the
answers. No advert, CV, profile or cover letter.

The candidate's name, phone number and every email address are replaced by
`[name]`, `[phone]` and `[email]` in questions and answers. Names of up to
four letters are often ordinary words ("Will", "An"), so they are only
replaced where they are written with a capital. A nickname, a former employer
or a link stays. It keeps the name away from the model; it does not make the
text anonymous.

The model is told to ignore spelling and style, and never to count age,
family, health, origin, religion and the like. That is an instruction, not a
guarantee.

## When it happens

The scheduler queues what has finished, at most twenty interviews per round,
and a worker scores them ([background-jobs.md](background-jobs.md)). "Score
now" does not wait for the scheduler and goes ahead of what it queued; the
page looks for the result every three seconds.

Whoever scores holds a claim (`run_token`) that is renewed every 15 seconds.
After 60 seconds without a sign of life it is free, and the old run cannot
store anything any more. So the scheduler and any number of clicks make one
scorecard. No transaction is open while a model is asked. Before each topic
the run checks that it is still wanted: after a withdrawal or a deleted
account nothing more is sent.

When the model does not answer, or not usably for any topic, the scheduler
tries again after 15 minutes, 1, 4 and 12 hours. After the fifth try only
"Score now" does. The other interviews it had queued leave the queue until its
next round, so that they do not use up their tries on a model that is down.

| What happens                              | Scorecard                                                      |
| ----------------------------------------- | -------------------------------------------------------------- |
| The candidate continues the interview     | Out of date and hidden while they write, made again at the end |
| The candidate asks for a person           | None, however much was answered; one from before is hidden     |
| Application withdrawn, rejected or hired  | No new one; one that is there stays readable                   |
| Company suspended, advert hidden          | No new one until that is over                                  |
| The candidate read that nothing is scored | None, not on request either, and the page says why             |
| Account of the candidate deleted          | Deleted with the interview, corrections included               |

### Who was told what

`interviews.terms_version` is the version of the explanation that was on the
page when the candidate agreed. Version 1 said that no program scores them.
That stays true for everyone who read it. The page sends its version along, so
a tab that was open during an update counts as the old one. Whoever changes
what happens with answers changes the text on the candidate's page and raises
`INTERVIEW_TERMS`.

## Corrections

One per topic, by anyone in the team, with an optional reason. Both values
stay on the page, and the person's is the one that counts
(`scoreThatCounts()`). "Not enough to say" is a possible correction as well.

**Scoring again keeps corrections.** The model changed its mind, not the
person. A correction from before the latest scoring is marked, so that
somebody looks at it again, above all when the candidate has written more
since. Taking a correction back brings the suggestion back.

Every correction belongs to a company (`company_id`), and is only ever read
with it. That matters for [general interviews](general-interviews.md), whose
scorecard several companies can see.

The activity log has who corrected which topic, the suggestion and the new
score, but not the reason.

## What the candidate sees

Before the start: that a model may suggest scores, what they are made of, that
the team can correct them, that they decide nothing, that they can read later
in words how each topic was judged, and that the company can be asked for the
numbers. The privacy page says the same.

Next to an open application the suggestions would read like a verdict of the
company, which they are not. So the candidate learns nothing of them until the
company has decided or shows them. Then there is a page with the words that
stand for each score and the quotes, without the numbers, and one request that a
person looks again: see [look-again.md](look-again.md). A scorecard that was
shown is not scored again by a model, only corrected.

That is not a way around anybody's rights. In the EU people can ask for the
data about them, which includes scores, reasons and corrections, and for an
explanation of a decision in which such a system played a part. Software that
evaluates applicants counts as high risk under the AI Act. Everything needed
for an answer is on the application page: the scores, the quotes, who
corrected what, and the name of the model. Whoever runs a copy has to answer
such requests, and should have the rest checked by someone who knows the law
in their country.

## Building on it

- `findScorecard(applicationId)` in `app/services/scorecard_service.ts`
  returns `{ interview, card }`; `isCurrent(card, interview)` says whether the
  card is about everything the candidate wrote. Use no other. For a general interview it is
  `findGeneralScorecard({ interviewId, companyId })`.
- `card.topics` is a list in the order of the guide: `title`, `score` (1 to 5
  or null), `gap` (why there is none), `reason`, `quotes`. `card.corrections`
  has `topic` (an index into it), `score` and `reason`.
- `findQuote()` in `app/domain/quotes.ts` and `redactor()` in
  `app/domain/redaction.ts` know nothing of interviews and can be used for
  other text.
