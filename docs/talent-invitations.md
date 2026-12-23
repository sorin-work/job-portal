# Shortlist and invitations

A company sees who fits an advert, applicants and people from the talent pool
in one list, and invites somebody from the pool to apply, or to apply and take
the written interview. It builds on the [talent pool](talent-pool.md), the
[match score](matching.md) and the [interviews](interviews.md).

## The shortlist

`/employer/jobs/:id/shortlist`, linked from the applicants of the advert.

- **Applicants** who are still in the running: not rejected, hired, withdrawn
  or deleted. Those without a score are at the end, not left out.
- **People from the pool** with at least one skill of the advert, while the
  advert is open. The 500 who share the most skills are compared.

Best match first. Nothing is stored, and the list moves or invites nobody. With
500 people from the pool the page takes about half a second on a laptop.

Somebody from the pool is compared by what the company can read of them
anyway (`poolMatchProfile` in `app/domain/shortlist.ts`): full years instead
of months, and no withheld skill. A score made from the rest would give it
away. It can make them a few points too low next to an applicant, and the
page says so.

## An invitation is a contact request

`contact_requests.kind` is `talk`, `apply` or `interview`. There is one flow
for all three, so the rules of the pool hold without being written twice: one
request per person and advert, 20 a day, 14 days to answer, half a year of
quiet after a no, a company one hides from gets a 404, and switching off ends
what is open. Two members who invite the same person at once wait for each
other, and the second is told that the company asked already.

It is sent from the profile, `POST /employer/talent/:id/requests` with `kind`,
so nobody is invited unread and the opened profile is in the audit log.
`interview` needs an interview that is switched on and a model.

| Answer    | What happens                                                   | The company sees |
| --------- | -------------------------------------------------------------- | ---------------- |
| Yes       | One application, name and email shared, phone and CV if ticked | The application  |
| No        | Nothing                                                        | "Not interested" |
| No answer | Nothing: ran out, switched off or hides from the company       | "No answer"      |

A yes makes the same application as the form on the advert
(`insertApplication` in `app/services/application_service.ts`), with the copy
of the profile. The candidate answers the advert's questions with it; without
the required ones there is no application, and the invitation stays open. The
work preferences are in the form and can be changed, as when applying. The CV
is not required here, because the company asked and not the candidate.

For `interview`, the existing `invite` from `interview_service.ts` runs after
the application is stored, and the candidate lands on the page that explains
the interview. Nothing starts before they agree there. When it cannot be done
any more (switched off, no model), the application stands and the team can
invite from it later. An advert that invites everybody who applies does so
here too.

## Somebody who applied already

A person can be an applicant and in the pool. The company cannot tell, and
nothing in the app may show it:

- The shortlist has both, with nothing to connect them. Leaving one out
  would be an answer. Applicants are listed without their headline, because
  the pool shows the same line without the name.
- An invitation to such a person is sent like any other.
- The candidate reads that they applied already and that the company does not
  know. **Yes** tells the company that the profile and the application are one
  person: the request points to the application they have, no second one is
  made and nothing in it changes, also when it was withdrawn or rejected.
  **No** is "not interested" as always, and the application goes on.

Before a yes `contact_requests.application_id` is empty, and a check in the
database keeps it so. After it, the shortlist shows the person once, as an
applicant.

If somebody applies with the form while an invitation waits, the invitation
stays open, and its page changes to the question above. Two answers at the
same moment, or an answer and the form, end in one application: the second
runs into the unique index and takes the one that is there.

An application that came through somebody's link keeps its referral when an
invitation follows, and an invitation leads to none: [referrals.md](referrals.md#together-with-invitations).

As before, a company may recognise somebody by their jobs and their text; the
preview and the privacy page say it.

## When things change

| What happens                                  | Invitation                                        |
| --------------------------------------------- | ------------------------------------------------- |
| Advert closed, expired or hidden              | No yes is possible, nothing is shared. A no is    |
| Advert open again before the 14 days are over | Can be accepted again                             |
| Company suspended                             | As with a closed advert                           |
| Questions of the advert edited                | The ones of now are asked                         |
| Sender leaves the company                     | Goes on; it is the company's invitation           |
| Candidate deletes the account                 | Deleted; an application from it becomes anonymous |

## Routes, tables and tests

| Method | Path                            | What                                                            |
| ------ | ------------------------------- | --------------------------------------------------------------- |
| GET    | `/employer/jobs/:id/shortlist`  | `?show=applicants` or `pool`, `?page=`                          |
| GET    | `/employer/talent/:id`          | `?job=` prepares an invitation to that advert                   |
| POST   | `/employer/talent/:id/requests` | Also `kind`: `talk` (default), `apply`, `interview`             |
| POST   | `/contact-requests/:id/accept`  | For invitations also `answers`, `coverLetter` and `preferences` |

- `contact_requests.kind`, and `application_id` (null when the application is
  gone; only with status `accepted` and never for `talk`).
- Audit action `talent.invite`, with the public id of the profile only.
- No new variables, and nothing for the scheduler: `endOldRequests` ends
  invitations too.
- Tests: `tests/functional/talent_invitations.spec.ts` and
  `tests/unit/shortlist.spec.ts`.
