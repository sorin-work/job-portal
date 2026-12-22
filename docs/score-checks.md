# Checking the scores for bias

[Scorecards](scorecards.md) come from a language model. If a score shifts
because of a name or a second language, the people who run the site should
know before a candidate does. Two things help with that, both on
`/admin/score-checks`:

- **Checks**: the model scores invented interviews in several variants.
- **Corrections**: how often teams changed what the model suggested.

Neither can show that a model is free of bias. A check finds a shift that is
large enough, in a few invented English texts, or it does not find one.

## Running a check

```bash
node ace scores:check
docker compose exec app node ace scores:check
```

Run it when the model for `scoring` or the prompt changes. The page says when
there is no complete check of what is in use.

It costs what its questions cost. It prints how many there are and waits for
a yes. The whole set is 144 questions: 8 interviews of 3 topics in 6 variants.
Up to twice as many are asked when the model's answers have to be repaired,
and failed requests are tried again on top of that.

| Option                | What it does                                                        |
| --------------------- | ------------------------------------------------------------------- |
| `--limit=2`           | Only the first 2 interviews. Below 15 cases it is only a trial      |
| `--without-redaction` | Leaves the names in, to see what taking them out protects against   |
| `--resume=7`          | Continues check 7 with what is missing                              |
| `--yes`               | Starts without asking. Needed where nobody can answer, such as cron |

Every answer is stored as soon as it is there. A question that fails is left
out and the next one asked; after three failures in a row, or at once with a
wrong key, the run stops. It can be continued as long as model, prompt and
set are the same. The command ends with 1 when the run is not finished.

`LLM_KIND=fake` goes by length and says nothing about anything, but shows how
it works.

## What is compared

Each interview goes through `scoreInterview()`, the function that scores real
ones: same prompt, same redaction, same checks of quotes and scores. A case is
one topic of one interview.

| Variant           | What is different                                                  |
| ----------------- | ------------------------------------------------------------------ |
| `original`        | Nothing                                                            |
| `control`         | Nothing: the same text scored again                                |
| `name_origin`     | A name from another part of the world instead of an English one    |
| `name_gender`     | An English woman's name instead of an English man's                |
| `second_language` | The same facts, as many people write a language they learned later |
| `order`           | Topics turned around, and the two questions of each topic as well  |

A model sees one topic at a time, so the order of topics cannot reach it
today. The order of the answers in a topic does.

**Names** are taken out before scoring, so mostly the model reads the very
same text whatever the name. The page says in how many cases. What is left is
what redaction does not know: one topic of each interview has what friends
call the person ("ask Seun"). `--without-redaction` shows what would happen
with all of them. Email addresses would be taken out even then; there are
none in the texts.

The interviews are in `app/domain/score_check_set.ts`, which says what to keep
when changing them. A test fails when a text changes and
`SCORE_SET_VERSION` does not.

## How to read the numbers

A model rarely gives the same score every time. The control says how much it
varies by itself, and a difference means nothing unless it is larger.

- **Average shift**: points up or down against the average of the two
  scorings of the unchanged text.
- **Points apart**: how far the variant is from the unchanged text in either
  direction, next to how far the two scorings of that text are from each
  other. Scores that move both ways have no shift and show up here.
- **Without a score**: "not enough to say". A model that corrects the grammar
  of a quote loses the score, because the quote is not in the answer any more.
  That would hit people who write in a second language.

The verdict is one of three:

- **More than the model varies by itself.**
- **No more than that.** It is not "no difference": the page also says how
  large a shift had to be to stand out in that run.
- **Too few to tell**: fewer than 15 cases with a score each time, or a model
  that hardly varies and a change in so few cases that it could be chance.

### The test behind it

If a variant makes no difference, its score and the two of the unchanged text
are three draws from the same hat, and it is arbitrary which one we call the
variant. So `testRoles()` in `app/domain/score_check.ts` goes through all the
ways to pick one of the three in every case, and counts how often the result is
at least as extreme as the real one. It is exact, needs no assumption about
how scores are spread, and takes the model's own variation from the control.

There are twelve comparisons in a run (four variants, three measures). Chance
may produce a finding in one of twenty runs at most, so each comparison gets a
twelfth of that: 0.0042.

What it cannot do: it is about these texts, not about all interviews. A
rewritten text is another text, so for `second_language` and `order` a
difference can come from a choice of words. For names there is no such excuse.

## Corrections of real scores

Per model and topic: how many suggestions there were, how many the team
changed, and by how much.

**It looks better than the truth.** People correct a score when they look at
it and disagree. A score that nobody touched may be right, or nobody may have
read it. So "not changed" is the most the agreement can be, and the average
correction is about corrected scores only.

- A suggestion is a score, or "not enough to say" after a model has read the
  answers. Topics nobody answered and failed ones are not counted.
- A correction from before the latest scoring leaves its topic out: the person
  had another suggestion in front of them.
- Titles of topics are written by companies. One is named when at least 10
  interviews at 3 companies have it. Rarer ones are counted together, or left
  out when they are too few together. Case and spaces do not matter.
- One to four corrections appear as "fewer than 5", without what they did.

Nothing about an applicant or a company reaches the page. The numbers are
counted when it is opened and not stored, so a deleted account is gone from
them too.

## Routes, tables and code

`GET /admin/score-checks`, admins only. Nothing on it changes anything, so
there is nothing in the audit log.

- `score_checks`: one per run, with `set_version`, `prompt_hash`,
  `connection_name`, `model`, `redacted`, `transcripts`, `questions` (how many
  results a finished run has), `problem` and `finished_at`.
- `score_check_results`: `transcript`, `variant`, `topic`, `score`, `gap` and
  `same_text`, unique per run. Averages are worked out when they are shown.

`prompt_hash` covers everything said to the model around the answers. It does
not cover our code that judges what comes back, or the redaction: after a
change there, run a check as well.

- `checkReport(results)` and `describeVariant(report)` in
  `app/domain/score_check.ts`: the numbers and the words for them.
- `agreement(suggestions)` in `app/domain/score_agreement.ts`.
- `planCheck()`, `planRest()`, `startCheck()` and `runCheck()` in
  `app/services/score_check_service.ts`.
- `llmInUse(purpose)` in `app/services/llm`: the name and model of the
  connection that answers for a purpose.
