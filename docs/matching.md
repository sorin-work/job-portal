# Match score

How well a profile fits an advert, as a number from 0 to 100 with the
reasons for it. No model is involved: `matchScore` in
`app/domain/matching.ts` is fixed arithmetic, so the same input gives the
same number.

The score sorts and explains. It never moves, rejects, hides or emails
anybody, and it is never shown without its reasons.

## What counts

| Part       | Points | How                                                                  |
| ---------- | ------ | -------------------------------------------------------------------- |
| Skills     | 75     | Required ones share 80 percent, nice-to-have ones 20                 |
| Experience | 25     | Years worked against the level: mid 2, senior 5, lead 7, junior none |

- When an advert has only required or only nice-to-have skills, they share
  all 75 points. A junior advert asks for no years, so skills are all of it.
- A skill held for less time than asked is worth half, and the rest in
  proportion to the years. Unknown years count halfway and the result is
  marked `partial`.
- Without a single skill in common the score is 0; years in another trade
  do not count.
- A skill with a passed [skill test](skill-tests.md) that the candidate shows
  counts a quarter of a skill more: with `n` skills asked for, `p` points for
  them and `t` passed tests, the share is `(p + t/4) / (n + t/4)`. One of two
  skills is 50 without a test and 56 with one.

The extra only ever adds. It cannot lift somebody who lacks a skill to 100,
and somebody who has everything is at 100 without a test. Without a test the
score is what it was before there were tests, and no reason mentions one, so
"none", "failed" and "kept private" are the same number and the same words.

All weights here, the quarter included (`TEST_PASSED_EXTRA`), are judgement and
have not been tuned on data. The quarter is small because the tests are
multiple choice and taken without supervision.

What never lowers a score:

- **Location and remote policy.** They can be named as a reason in favour
  ("in Rotterdam, where you live") but carry no points: a point for one
  person would be a point against the next. An application does not hold
  where somebody lives, so only candidates see that reason.
- **Too many years.** That would be age by the back door.
- **Gaps in a CV.** They are neither counted nor mentioned.
- **Name, age, education and the level people give their own skills.**
  None of them is read.

## Not enough information

A profile without skills, an application without a profile copy and an
advert without tags have no score. That is `known: false` with the cause,
never a zero.

## What an advert asks for

`job_tags` has `required` (default false) and `min_years` (1 to 20 or null).
Adverts from before these columns never said that a tag is a must, so
nothing was made one: their tags all count the same, and pages call them
"skills" and not "nice to have" until somebody marks one. `Job.skills` gives
the tags with their marks. Skills are matched by slug; the tag id in an old
profile copy can be out of date, because unused tags are deleted.

The form sends `tags` as before and `requirements` next to it. A request
without `requirements` leaves the marks of the tags it keeps alone.

## Where it is used

- **Applicants**, `?sort=match`: only when the employer picks it; the list
  is newest first otherwise and then shows no scores. It works on the
  filtered list, whatever the filters are. Applicants without a score have
  a part of their own after the others, with a link to it at the top.
- **One application**: the score with its reasons.
- **An advert**: candidates see their own fit, from today's profile.
  Next to it the same reasons skill by skill, without a number; see
  [missing-skills.md](missing-skills.md).
- **The shortlist of an advert**: applicants and people from the talent pool
  in one list. Of the pool only what a company can read anyway counts, so
  full years and no withheld skills; see
  [talent-invitations.md](talent-invitations.md).
- **`/for-you`**: up to 20 open adverts that share a skill with the
  profile, without those applied to.

The last two can also contain people and adverts without a skill in common that are
close in [meaning](semantic-matching.md). They say so, and no score changes.

An application is always scored from the copy of the profile it was sent
with, counted to the day of applying. The CSV download has no score, since
the number would travel without the reasons.

## Nothing is stored

Scores are worked out for each request in `app/services/match_service.ts`.
They cannot be out of date after an edit of the advert, and there is nothing
to delete with an account. The price is that sorting reads the profile copy
of every applicant the filters leave: about 0.6 seconds for 5,000 applicants
with long profiles on a laptop. An advert with many more than that wants
the skills in a table of their own, or a stored score that is dropped when
the advert changes. `/for-you` compares at most the 500 adverts that share
the most skills.
