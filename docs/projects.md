# Projects with several places

"Forty annotators who know medicine, from Monday" is one project and not forty
adverts. A company sets a number of places, dates and skills, chooses people it
knows and offers each a place. Whoever says yes takes one. When all are taken,
a yes leads to the waiting list.

A place is an agreement to take part. It is not an employment and not a
contract, and both sides read that (`NOT_A_CONTRACT` in
`app/domain/projects.ts`).

## Trying it

In the demo data `demo@example.com` has the project "Forecasts for a second
port" with two places: one is taken, one is offered to
`candidate@example.com`, who finds it under _Applications_.

## How it goes

1. The team creates a project at `/employer/projects`: title, description,
   places, first and last day, up to eight skills in the shape of an advert's
   requirements, and optionally adverts that feed it.
2. "Choose people" lists everybody the company can ask, with the match and its
   reasons. The team ticks people, picks the last day to answer and sends the
   offers in one step. Whoever cannot get one is named with the reason; the
   others get theirs.
3. The person gets an email, reads the project on `/project-places/:id` and
   says yes or no.
4. When somebody leaves, the place opens. The page names who is next on the
   waiting list, and a person clicks to offer it. Nothing is sent by itself.

## Who can be asked

Only people the company knows (`peopleKnownTo` in
`app/services/project_people.ts`):

- who applied to an advert of the project, or said yes to an invitation of the
  company, and was not rejected and has not withdrawn;
- who accepted a request to talk, as long as the company finds them in the
  talent pool. For somebody who switched it off or hides from the company it
  reads the same.

An application decides over a contact, so nobody who withdrew is asked by
another way. Everybody else in the pool is on a page of its own, with what a
search there shows and no name. They are asked to talk or to apply first, by
the rules of the [talent pool](talent-pool.md). Whoever is in both lists stays
in both, without a hint: leaving them out would tell. A selection names
applications and contact requests, never accounts.

The [match](matching.md) is the one of adverts, `matchScore`, without years of
work or place. No model ranks anybody. An applicant is compared by the copy of
the profile they applied with, a contact by what the pool shows.

## Where somebody is

| Status     | The team reads        | From                                                     |
| ---------- | --------------------- | -------------------------------------------------------- |
| `offered`  | Waiting for an answer | An offer                                                 |
| `placed`   | Has a place           | A yes while a place was open                             |
| `waiting`  | On the waiting list   | A yes when all were taken                                |
| `declined` | Said no               | A no. Not asked for this project again                   |
| `ended`    | No answer             | Time ran out, or what the offer rested on ended          |
| `left`     | Left                  | Gave up the place or the spot. Not asked again           |
| `removed`  | Taken out             | The company, a rejection, or closing. Can be asked again |

Whoever leaves two offers unanswered is not asked a third time. An offer that
ended because of a withdrawal or the pool does not count.

## The rules

- **The last place.** `acceptPlace` locks the row of the project, counts, and
  then gives a place or a spot on the list. Of two who say yes at the same
  moment the second reads that there is no place left. Every offer says before
  that this can happen, and the page says it again when all places are taken
  or more people were asked than there are places.
- **An offer does not hold a place.** Offering to more people than there are
  open places is allowed after ticking a box; without it nobody is asked.
- **Fewer places** than are taken are refused. Take somebody out first, so
  that they are told. Fewer than are taken and offered are fine.
- **What somebody says yes to.** The page sends a stamp of the project's
  revision and the number of the offer. When the title, text, client or dates
  have changed since, the yes is refused and they read it again. New dates are
  also sent by email to everybody who has a place, waits or is asked.
- **The waiting list** is in the order of the answers. The team can move
  somebody and has to write why; the reason and who did it stay on the page of
  the project, for the team. The person reads that the order can change, and
  not where they are on it. An offer from the list keeps the spot: if the
  place is gone again, they are back where they were. Choosing people past the
  list is possible, with a warning.
- **Two projects at once** are allowed: two half days fit. The team sees its
  own other projects with overlapping dates. The person sees all of theirs. No
  company learns about another one.
- **Days** are calendar days and are over when they are over in every time
  zone, at noon UTC of the next day.
- **Before the start** everybody with a place can have a list of things to do,
  see [project-start.md](project-start.md).
- **A copy** has everything but the people, this list too.
- **Closing** ends offers and the waiting list and tells these people. Whoever
  has a place keeps it. A project can be deleted while nobody was ever asked,
  and not while something is stored that somebody signed for it.

## What happens around it

| Event                                | Offer            | Waiting   | Place                                           |
| ------------------------------------ | ---------------- | --------- | ----------------------------------------------- |
| Application withdrawn                | `ended`          | `left`    | Stays                                           |
| Application rejected                 | `removed`        | `removed` | Stays                                           |
| Hired                                | Stays            | Stays     | Stays                                           |
| Pool switched off, or company hidden | `ended` \*       | Stays     | Stays                                           |
| Account deleted                      | Deleted          | Deleted   | Deleted; it opens and the team is told, no name |
| Company suspended                    | No yes, but a no | Can leave | Stays; no new offers                            |
| The last person of the company goes  | `removed`        | `removed` | Stays; the project is closed                    |

\* If it rests on a contact request.

## Emails

All go through the queue and are dropped when they are not true any more by the
time they are sent. What the company wrote (the description, a reason) is only
on the page.

| Email           | To        | When                                                             |
| --------------- | --------- | ---------------------------------------------------------------- |
| `project_offer` | Candidate | An offer                                                         |
| `project_news`  | Candidate | New dates, taken out, offer taken back, project closed           |
| `project_team`  | The team  | The last place is taken, a place opens. Not for every single yes |

## Routes

See `start/routes/projects.ts`.

| Route                                                   | What for                                           |
| ------------------------------------------------------- | -------------------------------------------------- |
| `GET /employer/projects`                                | The list; `/new`, `/:id`, `/:id/edit`              |
| `POST /employer/projects`, `PUT` and `DELETE /:id`      | Save, delete                                       |
| `POST /employer/projects/:id/copy`                      | Also `/close` and `/reopen`                        |
| `GET /employer/projects/:id/people`                     | People to choose from: `stage`, `show=everybody`   |
| `GET /employer/projects/:id/pool`                       | Nameless people from the pool                      |
| `POST /employer/projects/:id/offers`                    | JSON: `{offered, leftOut: [{name, reason}]}`       |
| `POST /employer/projects/:id/next`                      | Offer to the next on the list                      |
| `POST /employer/projects/:id/take-out`                  | With a `reason`                                    |
| `POST /employer/projects/:id/people/:personId/position` | Move on the list, with a `reason`                  |
| `GET /project-places/:id`                               | For the candidate; `/accept`, `/decline`, `/leave` |

Offering is limited to 30 steps an hour per company and 200 people a step.
There are no new environment variables. `scheduler:work` ends old offers.

## Tables

- `projects`: with `skills` as JSON and a `revision`.
- `project_adverts`: which adverts feed it.
- `project_people`: one row per person and project, with the status, the
  application or contact request it rests on, `starts_on` when they start later
  than the project, and `position` on the waiting list.
- `project_events`: what happened to each, with who did it, positions and
  reasons. Goes with the person, except for a line without a name when
  somebody with a place deletes their account.

## Not built

- A place does not start an offer with terms or an engagement by itself. The
  page [before the start](project-start.md) links to the form of an engagement
  for whoever was hired. Anything more would start from a `project_people` row
  with the status `placed`: it has the person, the application, the first day
  (`starts_on`, or that of the project) and the last.
- The day somebody starts cannot be changed for one person after the offer.
- The text of a project cannot be reported like an advert.
