# Where hiring gets stuck

A page for a company that says how long applicants wait in each stage, who
goes on, how long it takes to hire somebody and who is waiting now. For all
adverts together or for one, over 3, 6 or 12 months or all time, with a CSV.
It is linked from the dashboard. A hiring manager sees the numbers of the
adverts given to them, an interviewer none ([team-roles.md](team-roles.md)).

Everything is worked out from `application_status_changes`. No language model
is involved and nothing is stored.

## Trying it

In the demo data `demo@example.com` has a closed advert, "Customer Support
Engineer", with thirty-six applicants over five months. Dashboard, "Where
hiring gets stuck".

## What it does not show

It measures the process and the company, not people.

- No numbers per member of the team and no comparison of recruiters. The
  queries do not read `changed_by_id`.
- No breakdown by anything about candidates: not by age, origin, name,
  language, school, or what somebody sent.
- No reasons of rejections. They are written for one person, most rejections have
  none, and a count of the rest would look like more than it is. See
  [rejections.md](rejections.md).
- The only names are those of the ten applicants who have waited the longest,
  with a link, because somebody should answer them. The CSV has no names.

Please keep it that way when adding to it.

## Whom a number is about

The heading of every part of the page says which of three groups it counts:

| Group                                     | Used for                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **Applied in the period** (a cohort)      | Applied, days in each stage, who went on, interviews and other steps, stages in the months table |
| **Hired in the period**, whenever applied | Hired, from application to hire, from publishing to hire                                         |
| **Waiting now**, whenever applied         | Who waits right now                                                                              |

Time to hire goes by the day of the hire on purpose. Of those who applied last
month only the fastest can be hired already, so a cohort would always look
quick at its end.

A period is this month and the 2, 5 or 11 before it. Months begin at midnight
**UTC**, as they do for the AI budgets, so that colleagues in two countries see
the same numbers behind the same link.

## What the words mean

**A visit** to a stage runs from the move into it to the next move, or until
now. The first one, New, begins with the application. Times are the time that
passed divided by 24 hours, weekends included, and are shown as whole days that
have passed: 12.7 is "12 days". The CSV has one decimal.

**Days in a stage** are all visits of one applicant to it added up, so somebody
who goes back and forth counts once. It is over when the last visit ended with
a move by the company. The time between a rejection and taking it back belongs
to no stage.

**Skipped stages** do not count: an applicant who goes from New to Interview
never came into Reviewing, neither in its days nor in its applicants.

**Went on** from a stage means having been in a later one, or hired, at some
time after coming into it. Moving somebody back does not undo it, and is not
going on either. Those who did not go on are "not decided yet", "rejected" or
"withdrew" by how the application stands now, so the four add up. The share
who went on is of those the company decided about: went on and rejected.

**Withdrew** includes deleted accounts. It is neither a rejection nor a stage
that is stuck. The days until then count as "at least that long", like the
days of those who still wait.

**From publishing to hire** begins on the first day the advert was ever up
(`jobs.first_published_at`). Putting an advert back up keeps that day, because
the search went on; there is no other way to extend one. A copy is an advert of
its own and begins anew, so duplicate an old advert for a new search instead of
reopening it. Where the record would make an advert younger than an
application, the application counts.

**Interviews and other steps** are what was sent to those who applied in the
period, each in exactly one column: finished, started and not finished, never
started in time, asked for another way, application ended first (while the
invitation was still good), or still possible. Something sent again is the same
row, so only how it stands now is known. A video request does not record a
start. General interviews belong to candidates and are left out.

Moves are read in the order they were written, and a move never counts as
earlier than the one before it: clocks are corrected now and then. `from_status`
is not read. If the history and `applications.status` disagree, the status is
right.

In Interview and Offer the wait may be the candidate's. The history does not
say whose turn it was.

## Those who still wait

A stage in which fifty people have been sitting for two months and three were
rejected on the first day has an average of one day, if only finished visits
count. So nobody is left out. `daysUntil` in `app/domain/waiting_times.ts` works
out the share that is still in the stage after each day (the Kaplan-Meier
estimate): on every day on which people left, it shrinks by the part they were
of everybody watched for that long. "Half had left after 12 days" is where it
reaches a half, and "one in five takes longer than" where it reaches a fifth.
When everybody has left, these are the plain median and 80th percentile. There
is no average: a single forgotten application would decide it.

When too few have left, the answer is "more than N days". That is also the
answer as soon as one applicant would have to stand for more than three: with
two hundred who came yesterday and one from spring, the one says nothing about
the two hundred.

This assumes that those who withdrew would have waited about as long as the
others. If people withdraw because they wait, the real numbers are higher. The
column "Withdrew" says how many it concerns.

## Small numbers

`SMALL_GROUP` (10) in `app/domain/waiting_times.ts` is the only threshold.
Below it a share is "3 of 7", there is no "one in five takes longer than", a
month is hatched in the chart, and a stage is not named in the sentence. The
median is still given, next to how many applicants it is about.

## The sentence at the top

A rule, `verdict` in `app/domain/hiring_report.ts`:

1. Nobody applied in the period: it says so.
2. No stage that `SMALL_GROUP` applicants came into: too few to say.
3. Of the other stages, the one in which half stay the longest, in whole days.
   With the same number, the one where more people wait now.
4. If that is less than 3 days (`QUICK_DAYS`), nothing gets stuck, or it is too
   early to say when many are new.

It adds who waits there now, or the longest wait anywhere.

## Deleted accounts and closed adverts

Applications of deleted accounts stay in all numbers, without a name or a link.
Their clock stops on the day the account was deleted, and one that is still in
a stage is not "waiting", as nobody waits for the answer; the page says how many
there are. This is why the applicants of an advert can show a few more in a
stage than this page. Their interviews and other steps are deleted with the
account, so those numbers go down.

Somebody whose advert is closed or has ended still waits, and is counted.
Drafts have no applicants and are not offered.

## Charts

Plain SVG in `inertia/components/hiring_charts.tsx`, without a library: bars
with widths in percent. Fills differ in lightness and pattern as well as in
colour. Each chart is a picture with the numbers as its name for a screen
reader, and has a table with the same numbers. The page shows the last 24
months, the CSV all of them.

## Routes and tables

| Method | Path                   | What                                               |
| ------ | ---------------------- | -------------------------------------------------- |
| GET    | `/employer/hiring`     | The page, `?period=3`, `6`, `12` or `all`, `?job=` |
| GET    | `/employer/hiring.csv` | The numbers, one per line, likewise                |

An advert of another company, or a draft, is a 404. Downloading is not in the
activity log, because the file has nothing about a person.

`jobs.first_published_at` is set by the first "publish" and never changed. The
migration filled it for older adverts from the activity log, the current
`published_at` or the first application, whichever is earliest.

There are no environment variables.

## How fast it is

One query for the adverts, one for the applicants with their history as arrays,
one for each kind of step and one for ten names, however many applicants there
are. With 40,000 applicants of one company and 160,000 moves the query for all
time takes about 0.45 s, reading both tables once, and the calculation about
as long; one advert with 2,000 applicants takes 11 ms and uses the indexes that
were there. If a company grows far beyond that, the calculation belongs in a
background job, as it keeps the web process busy.
