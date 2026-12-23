# What is missing for this job

A candidate who opens an advert reads, skill by skill, what it asks for next to
what their profile says. Their saved jobs name up to three skills that are asked
for often and are not in the profile. Nothing is stored, no model is involved,
and no company learns that somebody looked.

To try it, sign in as `candidate@example.com` with the demo data and open _Site
Reliability Engineer_. For the saved jobs, save _Product Designer_ and _Design
Intern_ as well.

## On an advert

| The list says                         | When                                                     |
| ------------------------------------- | -------------------------------------------------------- |
| In your profile                       | The skill is there, for as long as asked                 |
| In your profile, more years asked for | It is there for less time, or without years              |
| Not in your profile                   | It is not there. That says nothing about the person      |
| (nice to have)                        | At optional skills of an advert that marks required ones |

It has no score, percentage or colour, and it says that one can apply whatever
is in it. "Apply now" stands above it, and applying asks nothing about it.

It is sorted from the reasons `matchScore` gives ([matching.md](matching.md)),
by `askedSkills` in `app/domain/asked_skills.ts`. Nothing is compared a second
time, so candidates and companies cannot read different things.
`tests/functional/asked_skills.spec.ts` compares both pages. The match with its
number is in the card below, as on `/for-you`; it leaves out the names that
stand in the list.

| Who                              | What they see                                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Candidate without skills         | One sentence and a link to the profile, no list                                                                         |
| Candidate who applied (withdrew) | No list: the company has its copy, and nothing here could change it. The match says that the application keeps its copy |
| Guest, employer, admin           | Nothing                                                                                                                 |
| Anybody, on a closed advert      | Nothing                                                                                                                 |
| Anybody, on an advert w/o tags   | Nothing                                                                                                                 |

### Skill tests

At a skill in the profile the list says what there is to do about its
[test](skill-tests.md): take it, go on with it, take it again now or from a day
on (after one that was not passed, was cut off or has run out), or show a pass
that only the candidate knows of. A pass that is shown reads "skill test
passed". A skill that is not in the profile has a word about its test only when
that was passed already, because it counts for nothing until the skill is there.

## To the profile and back

"Add it" and "Change the years" lead to a page with the level and the years of
that one skill; saving goes back to the advert. The page only knows skills of an
open advert or of the candidate's own saved ones and answers 404 for any other
word, since a tag can be a skill that only somebody's profile names. An entry
that exists keeps its own spelling.

An empty profile leads to the profile itself, with `?advert=42` and a link back
on it. `via=site` is kept on both ways, so an application still counts as coming
from the [company's own site](embedded-jobs.md). A page of a skill test has no
way back of its own.

## Over the saved jobs

- Counted are saved adverts that anybody can open today and that have tags.
- From three of them on. With two, a count repeats what the adverts say.
- A skill is named when at least two ask for it, up to three skills, the most
  asked for first. Between equal numbers the one that is required more often
  comes first, then the name decides.
- Required and nice to have count the same, and the page says so.
- Skills are the same when their tags are ("Node.js" and "node js").
- A skill that only lacks years is in the profile and is not counted.

## What it costs

| Page           | Guest | Candidate                                                                               |
| -------------- | ----- | --------------------------------------------------------------------------------------- |
| An advert      | None  | One query more than the match took already, three when one of its skills has a test     |
| The saved jobs |       | The seven queries of a match, once for all adverts, and only from three open adverts on |

After applying an advert costs what it did before.

## Routes

| Route                                        | What                          |
| -------------------------------------------- | ----------------------------- |
| `GET /profile/asked-skills/:slug?advert=42`  | The form for one skill        |
| `POST /profile/asked-skills/:slug?advert=42` | Saves it, back to the advert  |
| The same without `advert`                    | For a saved job, back to them |
| `GET /profile?advert=42`                     | The profile with a way back   |

For candidates only. There is no table and no variable.
