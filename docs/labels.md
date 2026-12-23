# Labels and lists

A company puts labels of its own on people it knows: "Java", "strong, but for the
next opening", "to call in spring". The list of applicants can be filtered by one,
and each label has a page with everybody who has it, across adverts.

**A list is a label.** There is no second thing to name, fill and share: whoever
wants a list of people to call in spring puts that label on them. The page of the
label is the list.

## Trying it

In the demo data `demo@example.com` has two labels. **Your adverts → Labels and
lists** shows them; "To call in spring" has people of several adverts.
`manager@example.com` sees only those of the advert they have.

## Using them

- **Where one works.** On the page of an applicant, for several ticked applicants
  in the list of an advert, and on a contact request that got a yes. One box is for
  choosing and for making: whoever writes a name that is there gets that label.
- **"Java", "java" and "Java " are one label.** Names are compared without case,
  stray spaces and signs nobody sees (`labelKey` in `app/domain/labels.ts`). The
  first way of writing it stays until somebody renames it.
- **30 labels for a company, 40 characters for a name.** With more nobody finds the
  right one, and a longer text is a note.
- **Order is kept** under "Labels and lists": rename, merge two that mean the same,
  delete. Merging gives everybody with the first the second one, and nobody twice.
- **In the list of an advert** the label is one more part of the address, next to
  stage, name, order, start date, hours and page, so a colleague can be sent the
  link: `/employer/jobs/7/applicants?stage=interview&label=3&sort=match`. A label
  that is gone shows nobody and says so, instead of everybody.
- **The CSV** has the applicants the list is filtered to, by all of these. It says
  nothing about labels: they stay in the app, like notes.

## Who can have one

| Who                                                         | Label                                         |
| ----------------------------------------------------------- | --------------------------------------------- |
| Applicants, also hired and rejected ones                    | Yes, on the application and not on the person |
| Who withdrew the application                                | No. Withdrawing deletes the labels            |
| Contacts from the talent pool who said yes to a talk        | Yes, on the request                           |
| Contacts the company does not find in the pool any more     | No. Hidden at once and deleted                |
| Who said yes to an invitation                               | On the application that came of it            |
| Everybody else in the pool, who has no name for the company | No                                            |
| Somebody whose account is deleted                           | No. All labels are deleted                    |

- **Withdrawing** ends labels because they are for getting back to somebody, and
  this person took the application back. A rejection does not: "for the next
  opening" is mostly put on people who did not get this one.
- **Contacts** follow the pool. Every page asks `visibleTo` again, so somebody who
  switches the pool off or hides from the company is off every list, count and
  filter in the same moment. `labelsAfterHiding` then deletes the rows, because
  nobody could find them to take them off. Coming back brings no label back. What
  they shared with their yes stays on the contact requests, as before.
- Somebody who applied to two adverts has labels on each application. Otherwise a
  hiring manager would learn from a label about the other one.

## Who may do what

| Role           | Sees                                                          | Does                                     |
| -------------- | ------------------------------------------------------------- | ---------------------------------------- |
| Owner          | All labels and everybody with one                             | Everything                               |
| Recruiter      | The same                                                      | Everything                               |
| Hiring manager | Labels that somebody they reach has, with the number of those | Puts them on and off, and makes new ones |
| Interviewer    | Nothing, like the other opinions of colleagues                | Nothing                                  |

Renaming, merging and deleting need `labels.manage`: they change what is on
applicants a hiring manager does not see.

What a hiring manager does not reach is left out without a hint: no name of such a
label in the filter or among the suggestions, no count that includes others, and
the same 404 as for a label that never was. A label that nobody has shows only to
owners and recruiters, because it says that it was on somebody. Two things can
still be inferred, both on purpose: whoever types "java" and gets "Java" learns that
the company writes it so, and that no more labels can be made means that there are
others.

## What it means for candidates

A label says something about a person. Next to every box stands that candidates can
ask what is stored about them, and the privacy page says that there are labels.

- The app never shows them to the candidate.
- They go to no model, no webhook, no chat and no email.
- They are **not in the public API**. A system outside of this one would keep
  opinions that are deleted here.
- `tests/functional/labels.spec.ts` has the list of files that read them. Something
  new that wants to has to be added there.

## The activity log

It has making (`label.create`), renaming, merging and deleting with the names,
because these change what everybody sees. **Putting a label on somebody and taking
it off is not logged**, not even without the text: the log is kept after somebody
deletes their account, and next to a line "made the label" with the same minute it
would tell which one it was. Who put it on, and when, stands next to the label and
goes with it. Hiring managers do not see the entries, as the names may be about
others.

## Working on it

- `app/services/label_service.ts` is the only way to read and write them. All
  reading starts from what somebody reaches (`reachedBy`).
- `app/services/label_removal.ts` has the two places where they end by themselves.
- Everything that changes labels locks the row of the company first
  (`for no key update`), then accounts, then applications. So two people who write
  the same name make one label, and nobody gets one after withdrawing. Rows of
  `labelled_people` are always locked in the order of their ids.

## Routes

See `start/routes/labels.ts`. Putting on and taking off is limited to 300 requests
in 10 minutes per account.

| Route                                                 | Right               | What                                                               |
| ----------------------------------------------------- | ------------------- | ------------------------------------------------------------------ |
| `GET /employer/labels`                                | `applicants.whole`  | The labels with how many people have them                          |
| `GET /employer/labels/:id`                            | `applicants.whole`  | Everybody with it: `stage` (or `contact`), `advert`, `page`        |
| `PUT /employer/labels/:id`                            | `labels.manage`     | `name`                                                             |
| `POST /employer/labels/:id/merge`                     | `labels.manage`     | `into`: the label that stays                                       |
| `DELETE /employer/labels/:id`                         | `labels.manage`     | Takes it off everybody                                             |
| `POST /employer/jobs/:id/applicants/labels`           | `applicants.decide` | `name` and `people`, up to 50 applications; with `off` it goes off |
| `POST /employer/applications/:id/labels`              | `applicants.decide` | `name`                                                             |
| `DELETE /employer/applications/:id/labels/:label`     | `applicants.decide` |                                                                    |
| `POST /employer/contact-requests/:id/labels`          | `applicants.decide` | `name`                                                             |
| `DELETE /employer/contact-requests/:id/labels/:label` | `applicants.decide` |                                                                    |

`GET /employer/jobs/:id/applicants` and `applicants.csv` take `label` with an id. The
CSV now also takes `stage`, `q`, `start_by` and `min_hours`, as the page does.

## Tables

- `company_labels`: `name` and `key`, which is unique in a company.
- `labelled_people`: `label_id` with either `application_id` or
  `contact_request_id`, who put it on (`added_by_id`, empty when that account is
  gone) and when. Goes with the label, the application and the request.

There are no settings in the environment.

## Left out

- Filtering by two labels at once.
- Colours, an order of one's own and labels that only one person sees. For the last
  the notes would be the place, and they are for the team as well.
- Labels in the shortlist, in projects and in the talent pool.
