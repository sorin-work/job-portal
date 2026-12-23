# Written interviews

An applicant can take a written interview at any hour. A language model asks
about the topics the employer chose, one question at a time, and follows up
on vague answers. The team reads the transcript. Afterwards a model suggests a
score per topic (see [scorecards.md](scorecards.md)). No application moves by
itself.

Next to each answer stands how it was written, see
[interview-signals.md](interview-signals.md).
This is about the interview of one advert. There are also
[general interviews](general-interviews.md) about a field, which a candidate
takes once and attaches to applications. They use the same turns, clock and
page.
Where a model for it is set up, an answer can also be spoken and then
corrected as text, see [spoken-interviews.md](spoken-interviews.md).

It needs a model for the purpose `interview` (see [llm.md](llm.md)). Without
one the links and buttons are hidden, finished interviews stay readable, and
an open invitation says that it is not possible at the moment.

## Trying it

```bash
LLM_KIND=fake LLM_MODEL=fake npm run dev
```

The canned interviewer changes its question every turn and follows up on
answers shorter than sixty characters. In the demo data
`candidate@example.com` has an open invitation for the backend advert, and
`demo@example.com` can read the finished interview of Tom Okafor.

## The guide

One per advert, at `/employer/jobs/:id/interview`: 3 to 8 topics, a time
limit, a maximum number of questions, a few words to the candidate, and two
switches (on or off, and "invite everyone who applies"). "Try it as a
candidate" runs the same interviewer; the conversation stays in the browser
and nothing is stored.

"What a good answer shows" is for the team and for scoring. The candidate's
page does not get it, and neither does the interviewing model: a candidate
could talk the model into telling. The page of the candidate shows the
titles of the topics beforehand. The scoring model does get it.

## Who decides what

`app/domain/interview.ts` decides, the model writes.

- Every topic is asked about once, in order. There are up to two follow-ups
  per topic, and only while enough questions are left for the other topics.
- It ends when all topics are through, the questions are used up or the time
  is. The model has no say in that: it only answers whether the last answer
  was vague, and both possible questions come with that answer.
- A model that cannot send the JSON for this is asked for a plain question
  about the next topic, and after two such turns only for that. The same
  happens when a model refuses to go on after an answer. The interview then
  has no follow-ups, but it works.
- A question may be tried for twice per allowed question and eight times
  more. After that the interview stops for a technical reason.

## The clock

The candidate can choose [more time](adjustments.md) before the start and take a
break between two questions. The company is not told.

The server keeps it. It runs only while a question waits for its answer, so a
slow model costs the candidate nothing. When the time is up, the page sends
what is in the box; the server takes answers up to 60 seconds late. An
interview nobody comes back to is finished when somebody opens it or by the
scheduler, with the time at which it was really over.

A question that arrives after the candidate left the page waits hidden, with
its clock stopped, until they say that they are back.

## When something fails

An answer is stored by one request, the next question is asked for by
another. When the model or the connection fails, the page offers to try
again. Text that is not sent yet is kept in the browser (`localStorage`).

A request that asks the model holds a claim (`turn_token`), taken under a
short row lock and renewed every 15 seconds. Other tabs wait for its question.
After 60 seconds without a sign of life the claim is free, and the old request
cannot store anything any more. No lock or transaction is held meanwhile.

A proxy in front of the app may give up before a slow model answers. The page
copes with that: it looks every two seconds whether the question is there.

## When things change around it

| What happens                                   | Interview                                                                  |
| ---------------------------------------------- | -------------------------------------------------------------------------- |
| Application withdrawn, rejected or hired       | Closed. Open again if the rejection is taken back                          |
| Advert closed or expired                       | Goes on: that stops new applications only                                  |
| Company suspended, advert hidden by moderators | On hold, no new invitations. The time of an open question goes on          |
| Guide edited                                   | One that has started keeps its topics; an invitation follows the change    |
| Guide switched off                             | No invitations and no starts; one that has started goes on                 |
| The company's AI budget is used up             | No starts until next month; invitations stay open, a started one goes on   |
| Invitation not taken up in 14 days             | Runs out; the team can invite again                                        |
| Ended before it was complete                   | The team can let the candidate continue where it stopped, with a new clock |
| Candidate asks for a person                    | Waits for an [answer of the team](adjustments.md#a-person-instead)         |
| Account deleted                                | Deleted with every question, answer and recording                          |

## What the model gets

The advert's title and text, the titles of the topics and the conversation;
not the candidate's name, contact details, CV or cover letter. Everything
written by people is fenced with `untrusted()`. Answers to earlier topics are
cut to 400 characters and the advert to 3,000, so that it fits into small
models. The rules forbid questions about age, family, health, origin,
religion and the like, promises about the job, and feedback on how it goes.
They are instructions, not a guarantee. Read a few transcripts, or a trial
run, before relying on a new model.

## Building on it

`interviewTranscript(interviewId)` in `app/services/interview_service.ts`
returns the topics (with what a good answer shows), the exchanges in order
(`topic`, `followUp`, `question`, `answer`), `finishedAt` and `endReason`. An
interview is over when `status` is `finished`. One that did not end with
`complete` can be continued; `finished_at` is then empty again and gets a new
value at the next end. `terms_version` says which explanation the candidate
agreed to; answers may only be used for what that one said.
