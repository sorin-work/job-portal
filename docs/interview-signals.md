# How interview answers were written

Under each answer of a [written interview](interviews.md) the candidate sees how
it was written: how long the question was open, when the first text came, how
many characters were pasted and how often the page was in the background. The
team sees the last two. The times would tell who had [more
time](adjustments.md), so it gets them for nobody (`forTeam`). Pasting from another model cannot be prevented. This makes
it visible, without a camera, pictures of the screen or a log of keys.

```
How it was written: The question was open for about 3 minutes. The first text
came after about 3 minutes. 280 of 322 characters pasted. The page was in the
background 3 times.
```

In the demo data `demo@example.com` finds it in the transcript of Tom Okafor.
There is nothing to set up, and no model is involved.

## What it is not

- **No verdict.** There is no threshold, colour, total or "cheating score",
  and the sentences are the same for every number. Do not add one: whoever
  dictates or uses a screen reader would be the first to stand out.
- **Not part of a scorecard**, and nothing a model gets to see. The numbers are
  in a table of their own, which `interviewTranscript()` does not read.
- **Nothing to sort or filter by.** They are not in the list of applicants, in
  the CSV or in an email.
- **No proof.** All but the time comes from the candidate's browser and can be
  missing, wrong or made up. The page says so to the team.

## What is counted

| Fact                               | From    | How                                                                                           |
| ---------------------------------- | ------- | --------------------------------------------------------------------------------------------- |
| How long the question was open     | Server  | The interview's own clock, from the question to its answer, also while the page is closed     |
| When the first text came           | Browser | From the question on the page to the first change of the box, however it is made              |
| Pasted characters                  | Browser | Those pasted or dropped into the box that are still in the answer when it is sent             |
| How often it was in the background | Browser | Another tab, window or program in front, or the page closed, for at least 5 seconds each time |

Text that was pasted and deleted again does not count. Neither does moving
one's own sentences or quoting the question. Where it is not clear what
happened, for example after "undo", less is counted and not more.

The page looks at the text in the box to tell these apart. Only the numbers
are sent. While an answer is being written they are kept in `localStorage`
next to the draft, so a reload changes nothing; there are places and times in
it, no text. They go as soon as the answer is stored.

### Ordinary ways to write

| Way                                                          | What is recorded                                                     |
| ------------------------------------------------------------ | -------------------------------------------------------------------- |
| Dictation of the system, a phone or a browser                | Nothing pasted, although whole sentences appear at once              |
| Dictation programs that paste, or have a window of their own | Pasted characters, or a page in the background                       |
| A screen reader                                              | Perhaps a late first text. Its short dialogs are below the 5 seconds |
| Input methods, autocorrect, word suggestions                 | Nothing pasted                                                       |
| Slow typing                                                  | A longer time                                                        |
| A draft in another window                                    | Pasted characters, and a page in the background                      |

The second and the last row look the same as pasting from a model, and no
program can tell them apart. That is why the note above the transcript names
these ways, for everybody and not only where something was pasted, and why it
says to ask the candidate. Times are rounded: exact seconds would look like a
measurement of the person.

## Nothing gets in the way of an answer

The answer is stored first. The numbers follow on their own after it, and an
error there is only logged. `believable()` checks each number: a whole one,
not negative, not more pasted than the answer has characters, no first text
after the end. Anything else is "not recorded" and never a reason to refuse
the answer. An answer without them says so, because missing is not zero.

## Who was told

The page before the start names what is noted, who sees it and what is not
noted, and the consent covers it. That is version 3 of the explanation
(`TERMS_WITH_SIGNALS`, see [scorecards.md](scorecards.md#who-was-told-what)).
Nothing is recorded in an interview that was agreed to under an earlier
version, also when it goes on later. The page of the team then says why there
is nothing. A tab that was open during an update counts as the version it
showed.

The candidate sees all four under their own answers, during the interview and
after it. Everybody who agreed before the times were left out for the team
agreed to more than happens now, so the version did not change. The trial run of an employer records nothing.

## Where it is

- No route of its own. `POST /interviews/:id/answers` takes an optional
  `signals: { firstTextSeconds, pastedCharacters, timesAway }`.
- Table `interview_answer_signals`: `message_id` (the answer, unique),
  `open_seconds`, `first_text_seconds`, `pasted_characters`, `times_away`, all
  four null for "not recorded". It is deleted with the answer, so with the
  interview and the account.
- `app/domain/answer_recording.ts` follows the text in the box,
  `app/domain/interview_signals.ts` has the checks and every word about it.
- `useAnswerSignals()` in `inertia/components/interview_signals.tsx` listens to
  the box; `AnswerSignalsLine` shows the facts.
- `recordSignals()` and `signalsOf()` in `app/services/interview_signals.ts`
  store and read them.

An answer that is not typed (a spoken one) should be sent without `signals`,
or its lines would describe a box nobody wrote in.
