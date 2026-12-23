# Referrals

A company promises a reward on an advert. Anybody with an account gets a
personal link to it, and whoever comes through the link and applies is credited
to the person who sent it. If they are hired and stay long enough, the reward is
due. The app keeps the record; the company pays outside of it.

The rules are in `app/domain/referrals.ts`, everything that touches the database
in `app/services/referral_service.ts`.

## The reward of an advert

`/employer/jobs/:id/referral`, linked from the form of the advert: an amount in
whole units, a currency, and the days the person has to stay (1 to 365, 90
suggested). There is none until somebody sets it, and a copy of an advert starts
without one, because a promise of money should not be made by accident.

What the advert promises at the moment somebody applies is copied to their
referral. Changing or removing the reward later changes nothing for them.

## The link

`/jobs/42-baker/r/5f0c…`, made on the page of the advert with a click.

- The code is 96 random bits and says nothing about who made it, and no page
  tells the visitor.
- A wrong code, one for another advert, or one whose owner is gone leads to the
  advert like any other, and nothing is remembered.
- One link per person and advert, for at most 30 open adverts at a time.
- The app sends no link to anybody. There is only a field to copy it from.
- It needs a confirmed address, and nobody gets one to adverts of a company
  they work for (`peopleOf`, so admins get none to the board's own adverts).

## Between opening and applying

The browser remembers it in the signed cookie `job-portal-referral`: the advert,
the code and the time, for 30 days and the last ten adverts. It survives signing
up and confirming the address. The first link to an advert stays; a later one
takes its place only when the owner of the first is gone or is the visitor.

**Nothing is stored on the server before somebody applies**, and nobody is told
how often a link was opened. The advert says that the link is remembered, with
a button to forget it.

The form says that they came through a link, what the sender gets and will see,
and has a button to leave it out. Without `referral` in the request there is no
credit: somebody who had the form open before the link was told nothing.

With another browser or after clearing the cookies there is no credit. Asking
"who sent you?" instead would invite inventing somebody.

## Who gets no credit

Checked when the form is shown and again when it is sent (`referralProblem`):

- **Oneself**, also with a second account, as far as the two accounts say so
  themselves: the same mailbox (`ana+x@…`, dots at Gmail) or the same phone
  number on both profiles. No addresses of computers and no fingerprints.
- **The team** of the company, when the application is sent.
- **People the company knew**: an application to any of its adverts, or a
  request or invitation from the talent pool, whatever became of it.

The applicant reads the reason. The one who sent the link does not, and sees
no more than that the number did not change. The company is told nothing at all:
"came through a link, but you asked them before" would say that a nameless
profile from the pool is this applicant. The other way round something remains:
an applicant with a referral is nobody the company had asked from the pool.

## Together with invitations

| What happens                                         | Result                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------- |
| Invited, then opens a link and applies with the form | No credit                                                               |
| Opens a link, is invited, says yes to that           | No credit: the application comes from the invitation                    |
| Applied through a link, is invited later, says yes   | The referral stays; the application shows both and says which was first |

## What the sender learns

`/referrals`, linked from the account page and from adverts one has a link to:
per link the number of people who applied, and the rewards, alike ones added up
("2 × €500, waiting"). No names, dates or ids, and nothing about people who
were not hired: a rejection, a withdrawal and a deleted account change nothing
on the page.

With a single applicant the number itself says that they applied, and a reward
that they were hired and whether they stayed. That cannot be avoided, so the
applicant is told before sending.

The company sees the sender's name on the application, and their email address
next to a reward. The sender reads that before making a link.

## The reward

| State     | When                                                       |
| --------- | ---------------------------------------------------------- |
| `applied` | The application is sent. There is no reward to show yet    |
| `waiting` | Moved to "Hired". The days start then                      |
| `due`     | The company says that the person is still there            |
| `not_due` | The company says that they left before, which it can early |
| `paid`    | The company says that it has paid. This is final           |

- `/employer/referrals` lists them, with what needs somebody first. The
  dashboard has a line with the numbers once there is a reward.
- "Still with us" works only after the time. An answer can be corrected until
  the reward is paid. If somebody started later than the click on "Hired",
  the company answers later.
- When the time is over, `askAboutRewards`, called by the scheduler, sends the
  team one email per hire (topic `applications`). After that it waits on the
  list. A suspended company is asked when it is back.
- `referralAfterMove` is part of every move of an application. Leaving
  "Hired" takes the reward back to `applied` unless it is paid, and being hired
  again starts the time again. The pipeline has no such move today.
- Closing, hiding or suspending stops new links and new credit. Rewards of
  people who applied before go on.

**The match does not know about any of this.** No score, list, order, CSV file
or prompt reads a referral, and a test compares all of them with and without.

## Deleted accounts

`forgetReferralsOf` runs in the transaction of `deleteAccount`.

| Who                     | What remains                                                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| The sender              | Links and referrals without a hire are deleted. Open rewards become `not_due`, paid ones stay; the company sees no name |
| An applicant, not hired | The sender's number. The anonymous application no longer says who referred it, so a hire after that makes no reward     |
| An applicant, hired     | The reward, about a "Deleted candidate": the company still owes it and can answer                                       |

## Routes, tables and tests

| Method | Path                             | What                                        |
| ------ | -------------------------------- | ------------------------------------------- |
| GET    | `/jobs/:ref/r/:code`             | Open a link; always redirects to the advert |
| POST   | `/jobs/:ref/referral`            | Make one's link                             |
| POST   | `/jobs/:ref/referral/forget`     | Forget the opened link                      |
| GET    | `/referrals`                     | One's links and rewards                     |
| POST   | `/jobs/:ref/apply`               | Also `referral`: keep the credit            |
| GET    | `/employer/jobs/:id/referral`    | The reward of an advert                     |
| PUT    | `/employer/jobs/:id/referral`    | Set it: `amount`, `currency`, `stayDays`    |
| DELETE | `/employer/jobs/:id/referral`    | Remove it                                   |
| GET    | `/employer/referrals`            | Rewards for people who were hired, `?page=` |
| POST   | `/employer/referrals/:id/answer` | `answer`: `stayed` or `left`                |
| POST   | `/employer/referrals/:id/paid`   | Mark a due one as paid                      |

- `referral_offers`: the reward of an advert now, by `job_id`.
- `referral_links`: `code`, `job_id` and `user_id`, one per person and advert.
- `referrals`: one per application at most. `link_id` is null when the sender's
  account is gone, `application_id` when the applicant's is and they were not
  hired. `amount`, `currency` and `stay_days` as promised, `status`, `hired_at`,
  `confirm_from`, `asked_at`, and who answered and paid when. Checks keep a
  reward from existing without a hire.
- Audit actions `referral.offer`, `referral.offer_remove`, `referral.stayed`,
  `referral.left` and `referral.paid`, without names.
- No new variables.
- Tests: `tests/functional/referrals.spec.ts` and `tests/unit/referrals.spec.ts`.
- Demo: two adverts of Harbour Analytics have a reward. Mira Ionescu, who has an
  offer for "Data Engineer", came through the link of `candidate@example.com`.
