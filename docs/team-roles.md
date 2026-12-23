# Who may do what in a team

Everybody in a company has one of four roles. Owners give them under **Company**.

| Role           | Sees                                                               | Does                                                                                                              |
| -------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Owner          | Everything                                                         | Everything: also the team, the company profile, sending offers, paying, the plan, AI models, the API and channels |
| Recruiter      | All adverts, applicants, projects, contractors and invoices        | What members could do before there were roles                                                                     |
| Hiring manager | The adverts given to them with everybody who applied, nothing else | Edits, publishes and closes them, decides about applicants, drafts offers, approves hours                         |
| Interviewer    | The applicants given to them, on a page of their own               | Notes, a rating and a [form](interview-kits.md) of their own                                                      |

Members from before became recruiters, and nothing changed for them. An
invitation carries the role. Admins are owners of the house company without a
row in `company_members`, see [house-adverts.md](house-adverts.md).

## Where it is decided

- **`app/domain/team_rights.ts`** has the rights of each role, `roleMay(role,
right)` and how far each role reaches: the company, adverts or applicants. No
  other file knows what a role means; a test reads the code and fails when a
  role name is compared somewhere else.
- **`app/domain/employer_routes.ts`** has one line per route of the employer area
  with the right it needs. `EmployerMiddleware` asks for it before the
  controller runs. A route without a line is refused to everybody, owners
  included, and `tests/functional/team_routes.spec.ts` fails.
- **`app/services/team_scope.ts`** narrows queries to what somebody reaches. Lists,
  counts, files, exports and single records all go through it.

```ts
ctx.membership.may('offers.send') // a right, in a controller
useMay()('offers.send') // the same on a page, for links and buttons

findAdvert(ctx, params.id) // 404 when it is not theirs
findApplication(ctx, params.id)
advertsOf(ctx) // queries of what they reach
applicantsOf(ctx)
onlyAdverts(query, ctx, 'jobs.id') // narrows a query of another table
onlyApplicants(query, ctx, { id: 'applications.id', jobId: 'applications.job_id' })
```

## A new page

1. Add the route to `employer_routes.ts` with a right that exists. A new right goes
   into `team_rights.ts` and into the table of `tests/unit/team_rights.spec.ts`.
2. Load adverts and applicants with the functions above. What belongs to the
   company as a whole needs a right from `COMPANY_WIDE_RIGHTS`, which roles with a
   narrower reach never have.
3. Say in `mailAddressesOf` what an email is about: `{ jobId }`,
   `{ applicationId }` or `'company'`.
4. A new kind of entry in the activity log is hidden from hiring managers until
   `app/services/team_activity.ts` knows how it hangs on an advert.

## What hidden means

Something that somebody does not reach answers like something that does not
exist: 404 with the same page. What their role does not include at all is a
403, before anything is looked up, so it says nothing about the record. Counts,
charts, pages of a list, the activity log and the marks in the talent pool leave
out what is hidden, without a hint that there is more. The tests add hidden
adverts and applicants and compare every page before and after.

Two things a hiring manager can still infer, both on purpose:

- Somebody in the talent pool who a colleague asked already cannot be asked at the
  moment. The page says only that, not why.
- When times for a talk are chosen, a colleague who is busy is shown as busy,
  without what it is.

If the AI scored a general interview that a candidate attached to several
applications, a correction of the score counts for the whole company.

## The page of an interviewer

It is a page of its own and not the big one with parts left out, so that a part
added there does not appear here by itself.

- **Shown:** name, headline, stage, cover letter, profile, CV, start date, hours,
  time zone, their own talk with time, place and people, and their own notes,
  rating and form about the talk.
- **The CV is shown** because without it there is little to talk about.
- **Email and phone are not**, because the talk is arranged here and everybody
  gets the place from here. They mostly stand in the CV too, so this is about
  what is needed and is no protection.
- **Not shown:** minimum pay, answers to the questions of the advert (companies ask
  about pay there), offers, scores, interviews, recordings, exercises, the
  referral, requests to look again, reasons of a rejection, [labels](labels.md), and the notes, ratings and
  forms of others, so that everybody makes up their own mind. The page of their form does
  not say either that the model has scores.

## Giving and taking

| What         | Who                                          | Where                                                       |
| ------------ | -------------------------------------------- | ----------------------------------------------------------- |
| A role       | Owners                                       | Company, "Change role"                                      |
| An advert    | Owners and recruiters                        | The form of the advert; owners also with the role           |
| An applicant | Owners, recruiters and their hiring managers | The page of the applicant, or by choosing them for the talk |

- It counts from the next request, also in pages that are open and for links to
  CVs and recordings from before: whoever plays or downloads is asked again.
- Whoever loses an applicant is taken out of the talk with them, like somebody who
  left the company. Without anybody left a booked talk is cancelled.
- Another role takes away what was given for the one before. Whoever becomes an
  interviewer keeps the applicants they have a talk with ahead.
- What was given goes with the membership, and with the account of the candidate.
- The last owner stays: they cannot leave, get another role or delete their
  account while others are in the company. Rows are locked, so two owners cannot
  step down at the same moment.
- When an owner loses the role, the invitations they sent and nobody accepted
  yet are withdrawn. API tokens they made stop working.
- Everything is in the activity log: `member.role` with the role before and after,
  `job.managers` and `application.interviewers` with who got it and who lost it.

## Mail

`mailAddressesOf(companyId, topic, about, { needs, trx })` writes to those who have
the right for the topic and reach what it is about. When nobody has it, the owners
get it. Interviewers get the emails about their talks and no others. About weeks
that wait for approval a hiring manager gets an email of their own, with the weeks
they can open.

API tokens and webhooks belong to the company and are not narrowed. Only owners
make them.

## Routes

| Route                                         | Right               | What                                           |
| --------------------------------------------- | ------------------- | ---------------------------------------------- |
| `GET /employer/company/members/:id`           | `team.manage`       | The role of a member and the adverts they have |
| `PUT /employer/company/members/:id/role`      | `team.manage`       | `role`, and `adverts` for a hiring manager     |
| `PUT /employer/jobs/:id/hiring-managers`      | `adverts.assign`    | `members`: exactly these have the advert       |
| `PUT /employer/applications/:id/interviewers` | `applicants.assign` | `members`: exactly these have the applicant    |

## Tables

- `company_members.role` and `company_invitations.role`: `owner`, `recruiter`,
  `hiring_manager` or `interviewer`, with a check and no default.
- `company_member_adverts`: `member_id`, `job_id`, `created_at`.
- `company_member_applicants`: `member_id`, `application_id`, `created_at`.

Both go with the membership and with the advert or the application. Rolling the
migration back makes recruiters members again and **removes hiring managers and
interviewers from their companies**: the version before would show them everything.

There are no settings in the environment.

## Left out

- A role with rights of a company's own choice.
- Somebody besides owners who may send offers.
