# Asking a person to look again

After a [scored interview](scorecards.md) the candidate can read how each topic
was judged, once the company has decided or shows it earlier. If they see it
differently, they can ask once that a person looks at it again. The company
answers within 14 days, and the answer stays next to the scorecard.

There is nothing to switch on. Without a scorecard there is nothing here
either, and no model is asked for any of this.

## Trying it

```bash
LLM_KIND=fake LLM_MODEL=fake npm run dev
```

As `demo@example.com` open the application of Tom Okafor and press "Let the
candidate read it". As `tom.okafor@example.com` (same password) open the
application, read how the interview was judged and ask. As `demo@example.com`
answer it below the interview.

## When something shows

| The application                        | The candidate                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| Open                                   | Nothing, and no word that there is something                                  |
| Open, and the company showed it        | Can read it and ask                                                           |
| Rejected or hired                      | Can read it and ask                                                           |
| Withdrawn                              | Can read it. Cannot ask: they ended it, nobody is left to look                |
| Rejection taken back                   | Hidden again, unless the company showed it or they had asked                  |
| Interview continued after it was shown | Hidden. The new scorecard shows when a person shows it, or after the decision |
| Account deleted                        | All of it is deleted with the interview                                       |

An unanswered or answered request always keeps the page open; what was judged is
on it only when the table says so.

Scorecards from before this feature follow the same rules. So the candidates of
applications that are over can read theirs, but the 30 days to ask count from
the decision and not from the update.

"Nothing" is meant literally. Both addresses answer 404 as for an interview that
never existed, before they look at what was sent, and `judgement` on the page of
the application is null either way. For an open application the query asks for
scorecards that were shown and for no other, so the time it takes says nothing.

Showing it is a click of the team ("Let the candidate read it"), sends an email
and cannot be taken back, because it may have been read. From then on, and from
a request on, no model scores that interview again: the page would change under
the reader without a person having done anything.

## What the candidate reads

Per topic:

- the words that stand for the score that counts (`SCORE_MEANINGS`), or "Not
  enough to say" and why;
- whether a person changed the suggestion, came to the same, or did neither;
- the quotes the model relied on, which are their own sentences.

The page says itself what is not on it:

- **The number and the reason of the model.** The number would be read as a
  grade; nobody has checked the reason. The page says that both exist and that
  the company can be asked for them. To show the numbers after all, add the
  score to `judgedTopic()` in `app/domain/look_again.ts` and change the text of
  the page, the text before the start of an interview and the privacy page.
- **What a good answer shows**, which the team wrote for itself.
- **Names, notes, ratings, reasons of corrections**, other candidates and which
  model it was.
- **How the answers were written.** The candidate sees that under each answer on
  the page of the interview already, and it is no part of a score.

`judgedTopic()` and `judgementForCandidate()` in
`app/presenters/look_again_presenter.ts` pick every field by hand.

## What it covers

The written interview for one advert. **General interviews are not covered**:
the same scorecard is read by several companies, each with corrections of its
own, and none of them is the one to ask. **Coding exercises** have no scorecard.
The page says both.

## The request

- Once per interview. `look_again_requests.interview_id` is unique.
- With a reason of 10 to 2,000 characters. It goes to no model.
- For 30 days (`ASK_WITHIN_DAYS`) from the decision, or from the day the company
  showed it, whichever is later.
- It changes nothing by itself: no score, and not the decision.

## The answer

The request stands above the scorecard, with the day the answer is due
(`ANSWER_WITHIN_DAYS`, 14). The form comes after the transcript, so the reason
and the answers of the candidate are read on the way to it, and whoever answers
ticks that they did.

- **Written by a person.** There is no draft by a model. Whether somebody pastes
  one in cannot be seen.
- **It says whether a score changed.** Scores are corrected on the scorecard as
  always, each with its entry in the activity log. The answer is refused when it
  does not say the same as the scores: they are compared with what counted when
  the candidate asked.
- **Better by somebody else.** The page names who had corrected a score or made
  the decision by the time of the request, and warns them. They are not stopped,
  because a team of one has nobody else. The candidate reads whether it was one
  of them, without a name. Who only read the scorecard or talked about it, the
  app cannot tell, and both pages say so.
- **Late answers count.** When the day has passed the candidate sees that there
  is no answer, that the company was reminded, that nothing changes by itself,
  and the way to the company's website. Nobody else is told, and nothing is
  decided for the company.
- Once it is there it cannot be changed.
- When the candidate withdraws first, no answer is needed or possible.

## Emails

| Mail                              | To                       | When                                           |
| --------------------------------- | ------------------------ | ---------------------------------------------- |
| `look_again`, `asked`             | Team, topic "interviews" | At once                                        |
| `look_again`, `soon`              | the same                 | 3 days before it is due (`REMIND_DAYS_BEFORE`) |
| `look_again`, `late`              | the same                 | Once, after it was due                         |
| `interview_judgement`, `released` | Candidate                | The company shows it before a decision         |
| `interview_judgement`, `answered` | Candidate                | There is an answer                             |

The reason and the answer are in none of them. The email about a rejection does
not mention that there is something to read; the page of the application does.
Reminders come from the scheduler (`remindOfLookAgain`), also while the advert is
hidden or the company suspended, since it can answer then as well.

## What stays outside

Requests and answers are not in the public API, in no webhook, not in the list
of applicants and not in the CSV. An answer does not count as a change of the
application. The activity log has that a scorecard was shown
(`interview.release`) and that a request was answered (`interview.look_again`),
with whether something changed and whether it was late, but no text.

## Open: the law

No page claims that this fulfils a law, and this page does not either. In the EU
there are rules about automated decisions, about explaining them and about a
person looking at them, and whoever runs a copy has to find out with somebody who
knows the law there:

- whether the words without the numbers are enough of an explanation;
- whether one request, 30 days to ask and 14 to answer are;
- whether somebody who judged before may be the one who answers;
- what has to happen when a company does not answer.

People can ask for all data about them whatever this page shows. Whoever
[downloads their data](data-export.md) gets the numbers, reasons and corrections
too, by the same rule: once the company has decided or shows the scorecard, and
not a word before that.

## How it is built

| File                                     | What                                      |
| ---------------------------------------- | ----------------------------------------- |
| `app/domain/look_again.ts`               | The rules, the limits and `judgedTopic()` |
| `app/services/interview_judgement.ts`    | What the candidate may know; reads only   |
| `app/services/look_again_service.ts`     | Showing, asking, answering, reminding     |
| `app/presenters/look_again_presenter.ts` | The props of both sides                   |
| `inertia/components/look_again.tsx`      | The parts on the pages of an application  |
| `inertia/pages/candidate/judgement.tsx`  | The candidate's page                      |

Every change locks the application, then the interview. Corrections lock the
interview as well, so the scores cannot move while an answer is compared.

| Route                                               | Who       | What                                                 |
| --------------------------------------------------- | --------- | ---------------------------------------------------- |
| `GET /interviews/:id/judgement`                     | Candidate | The page, or 404                                     |
| `POST /interviews/:id/look-again`                   | Candidate | `reason`. 20 an hour                                 |
| `POST /employer/applications/:id/scorecard/release` | Employer  | Shows it. 120 an hour together with the next         |
| `POST /employer/applications/:id/look-again`        | Employer  | `answer` (20 to 3,000 characters), `changed`, `read` |

- `interview_scorecards`: new `released_at` and `released_by_id`. The first is
  also set, without the second, when a candidate asks after a decision. Both are
  emptied when the interview was continued and scored anew.
- `look_again_requests`: `interview_id` (unique, goes with the interview),
  `reason`, `asked_at`, `due_at`; `about_scored_at`, `scores_before` and
  `judged_by` (ids of users) as things were when they asked; `reminded_at`,
  `late_told_at`; `answer`, `changed`, `answered_at`, `answered_by_id` and
  `answered_by_judge`. A check wants all of an answer or nothing.

There are no variables.
