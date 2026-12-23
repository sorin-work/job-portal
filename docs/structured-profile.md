# Skills, experience and education

The part of a candidate's profile that software can read. The candidate
fills it in on `/profile`; it is private until they apply, and the employer
then gets a copy. Candidates who switch on the
[talent pool](talent-pool.md) also show parts of it there, without their name.

## Tables

All three have `user_id` (deleted with the account), `source` (`manual`,
`cv`, `github` or `linkedin`) and timestamps.

| Table                   | Columns                                                                   | At most |
| ----------------------- | ------------------------------------------------------------------------- | ------- |
| `candidate_skills`      | `tag_id`, `name`, `level` 1 to 4, `years`                                 | 50      |
| `candidate_experiences` | `title`, `company`, `location`, `start_month`, `end_month`, `description` | 30      |
| `candidate_educations`  | `school`, `degree`, `field`, `start_year`, `end_year`                     | 20      |

- A skill stands once on a profile (unique on `user_id` and `tag_id`).
  Level and years may be unknown (null); 0 years means less than one.
- Months are dates on the first of the month in the database and text like
  `2021-03` in the code. An `end_month` of null means "still there".
- Links are in `candidate_links`, see [profile-sources.md](profile-sources.md).
- Finding candidates by skill uses the index on `tag_id` and `years`.

## Code

- `app/domain/profile.ts`: the types, limits, labels, what is refused,
  `totalExperienceMonths` and the snapshot. No framework, used by the pages
  too.
- `app/services/profile_service.ts`: `loadStructuredProfile` and functions
  to add, update and remove an entry. They take an optional transaction,
  check limits, dates and duplicates, and throw `ProfileRefused` with the
  field and a message. An entry is `manual` unless the caller says otherwise; one
  that the candidate edits becomes `manual`.
- `app/validators/profile.ts`: lengths and types of what a form sends.

Years of experience count each month once, however many jobs cover it, and
leave out gaps. The first and the last month of a job both count.

## Skills and tags

An advert and a profile mean the same skill when they have the same row in
`tags`, which is found by slug. `Tag.findOrCreateMany` is the only way in,
for adverts and for skills. `+` and `#` are spelled out in the slug, so C,
C++ and C# are three tags.

Tags are free text, so what a candidate types is kept away from everyone
else:

- `candidate_skills.name` holds the candidate's spelling. The tag's name is
  what adverts show, and the first advert that uses a tag decides it.
- Lists of tags (the landing page, the title of `/jobs?tag=`, the
  suggestions on the profile) hold tags of open adverts only. Use
  `listedTags` or the `listed` scope for new ones.
- A tag that no advert and no profile uses any more is deleted when the
  skill is removed or the account is deleted.

## The copy on an application

`applications.profile_snapshot` is the structured profile as JSON plus a
`version`, made in the transaction that creates the application. Read it
with `readSnapshot`: it answers null for applications from before the
column, for anonymised ones and for an empty profile. Employers see the copy
without ids and without `source`, and the total experience as of the day of
applying.

A skill can carry `testPassed`, the month of a passed
[skill test](skill-tests.md), when the candidate shows it and it was valid on
that day. `loadStructuredProfile` puts it there; it is not a column. Copies
from before the tests do not have it.
