# What an applicant learns from a rejection

Whoever rejects an applicant can add a reason from a short list, a text, both
or nothing. The candidate gets it with the email and sees it on the
application. With a language model the text can be drafted from the advert and
notes that somebody picks by hand.

With the demo data, `jonas.berg@example.com` was told why by _Harbour
Analytics_, whose owner is `demo@example.com`. `LLM_KIND=fake LLM_MODEL=fake`
gives canned drafts; they repeat the start of the first note on purpose, so
that the warning about it can be seen.

## Rejecting

On the page of an applicant, "Reject" opens a form with the button to send
already in focus: two clicks or two times Enter, as with the question that was
there before. Without a reason and a text the email is to the letter the one
from before there was any of this; a test holds it to that.

What was typed is not lost. Refusals come back to the form with the text in
it. If the application cannot be rejected any more, because a colleague was
quicker or the candidate withdrew, the text is shown as "not sent". It is also
kept in `sessionStorage`, for this tab only, in case the session has ended
meanwhile.

This is the only place that rejects. The list of applicants has no buttons,
and `offerBeforeMove` only withdraws an open offer when somebody rejects.

## The reasons

`REJECTION_REASONS` in `app/domain/rejection.ts`. Each is a sentence about the
job that can be read out to the person, and the team sees the same words as the
candidate. When adding one: nothing about age, family, health, origin or
permits, no "overqualified", and no "fit with the team", which says nothing and
hides all of those. A key that is in use stays in the list. The form says the
same about the text, and does not check what people write themselves.

## What is kept

`application_rejections`, one row per rejection that said something:

| Column             | What                                                     |
| ------------------ | -------------------------------------------------------- |
| `application_id`   | The application; the row goes with it                    |
| `status_change_id` | The step in the history it belongs to, unique            |
| `reason`           | A key of the list, or null                               |
| `message`          | Up to 1,000 characters, or null. One of the two is there |
| `created_at`       |                                                          |

`moveApplication(application, to, actor, company, explanation?)` stores it
(`recordRejection`) in the transaction that moves the application and queues the
email. The email carries the id of the row, not the text. One call is about one
application, so rejecting several can give each the same explanation or none.

**Reopening** takes the decision back, and the reason with it: the candidate
does not see it on the page any more, since it explains something that is not so.
The team keeps seeing it, marked as said before the application was reopened.
Another rejection has its own explanation or none, and never the old one. An
email that is still waiting has the words of its own rejection.

**Deleting the account** deletes the rows. An application whose account is gone
gets none, because nobody is left to read it.

**Where it does not go**, decided one by one:

| Place                      | Decision                                                                                |
| -------------------------- | --------------------------------------------------------------------------------------- |
| Public API                 | Not in it. It was written to one person; the API says that the stage is `rejected`      |
| Webhooks                   | As before: `application.moved` with ids, nothing about a reason                         |
| CSV of applicants          | Not in it, like notes: a file is passed on                                              |
| "Where hiring gets stuck"  | Not counted. Most rejections have no reason, so a count would look like more than it is |
| Activity log               | "Moved an applicant", as before. The log outlives a deleted account                     |
| Match, scores, other calls | Nothing reads it                                                                        |
| The person who referred    | Learns neither the reason nor the rejection, as before                                  |

## A draft from notes

Hidden without a model, for people without a confirmed email address, for
suspended companies and where there are no notes. It is the purpose `rejection`
with its own line on the usage pages, and it counts towards the budget of the
company or goes to the company's own model, see [llm-usage.md](llm-usage.md).

**What is sent.** Title and text of the advert, the notes that were ticked, and
the reason if one is chosen. No note is ticked to begin with, and at least one
has to be. The form says what is sent and whether to the model of the site or of
the company, before the button. Taken out before: the name, phone number and
all email addresses in the notes, and the names of the people who work for the
company or wrote a note here, also in the text of the advert. That finds names
as the app knows them, not nicknames. The title is sent as it is. Who wrote a
note, ratings, scores, signals, the CV and other notes are never read for this;
a test compares the whole prompt.

**Notes are material, not instructions.** They go in through `untrusted()`.

**It never sends itself.** The answer is a text in the field of the form, and
the server keeps none. Rejecting takes the text from the request and nothing
else, so there is nothing to ask the server for that would send an unseen draft.
A mark (part of a hash) of the last ten drafts stays in the session, and a text
that is still one of them is refused without the tick "I have read this draft".
Changing it is the other way. That shows that a person had it in front of them,
not that they read it well.

**What the model must not do**, and what checks it:

| Risk                            | In the prompt                                                   | After the answer                                                                                 |
| ------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A note comes out word for word  | Own words, no quotes, no mention of notes                       | Five words in a row (ten signs in Chinese, Japanese, Thai) from a note, unless in the advert too |
| A fact nobody wrote             | Every statement must be in the notes; never add, guess, sharpen | Numbers and names that neither the notes nor the advert have                                     |
| A promise                       | No contact, other job, keeping of documents, "apply again"      | Words such as "we will", "in the future", "keep your"                                            |
| Something about the person      | Leave out even if the notes have it                             | Words such as age, family, accent, culture                                                       |
| A label such as `[name]`        | Never write them                                                | The text cannot be sent with one                                                                 |
| Notes that should not be shared | An empty text is a good answer                                  | "Nothing that can be said" instead of a draft                                                    |

What is found stands next to the text with the passage, until that passage is
gone. It blocks nothing: these compare words, and two of them know only English.
They miss a note that was put in other words and an invented fact without a
number or a name. The person who sends it is the check that counts.

## Routes

| Method | Path                                         | What                                                                      |
| ------ | -------------------------------------------- | ------------------------------------------------------------------------- |
| POST   | `/employer/applications/:id/status`          | With `rejected` also `reason`, `message`, `confirmed`, all optional       |
| POST   | `/employer/applications/:id/rejection-draft` | `notes` (1 to 10 ids), `reason`; JSON with `text` (or null) and `remarks` |

Thirty drafts an hour for a company. Rejecting has no limit. There are no
environment variables.
