# Talent pool

Candidates can let companies find them. A company with an open advert
searches the pool, reads profiles without names, and asks somebody to talk.
It learns who that is only after a yes.

The switch is off for everybody, also for accounts from before the feature:
no row in `talent_profiles` means off. Switching on needs a confirmed email
address, at least one skill or job, and a tick that the preview was read.

## What a company sees

`publicCandidate` in `app/domain/talent.ts` is the only way from a profile to
a company, and the preview on `/profile/visibility` is its result. It is an
allow-list, and a test fails when a field is added to it.

| Shown                                             | Not shown                            |
| ------------------------------------------------- | ------------------------------------ |
| Headline and the text about themselves            | Name, email, phone, CV, user id      |
| Skills with level and years                       | City, and where a job was            |
| "Test passed", if the candidate shows the test    | Any other skill test, and the date   |
| Job titles, years (not months) and descriptions   | Education                            |
| Country, if chosen                                | Whether they hide from a company     |
| Names of employers, if the candidate allows them  | Names of employers, unless allowed   |
| Fields with a valid general interview, if allowed | When it was, the answers, the scores |

Free text goes through `maskPersonal` (`app/domain/mask.ts`). It replaces the
candidate's name, city, email addresses, phone numbers and links, and the
employers when those are not shown, with `[removed]`. It finds the obvious
ones and not everything, which the preview says.

- The list of results shows less than a profile: no text about themselves, no
  descriptions, eight skills and two jobs. Opening a profile is written to the
  audit log (`talent.view`) with the public id and nothing else about the
  person; a list is not.
- The search looks only at the masked text, so searching for a name or a hidden
  employer does not confirm a guess. A skill with a name or an address in it is
  neither shown nor found.
- A company that has the same person as an applicant can recognise them by the
  jobs and the text. They are not taken out of the pool for that company; the
  preview and the privacy page say it.

## Hiding from companies

The companies in the experience do not find the candidate unless the candidate
lets them in, and the candidate can add others. `companyKey` and `sameCompany`
(`app/domain/company_key.ts`) compare names without case, accents and legal
forms. Two names also match when one is the beginning of the other, so "Acme"
hides from "Acme Germany GmbH". In doubt they match.

`visibleTo` in `app/services/talent_service.ts` applies this in the query.
Every read for a company starts there, so counts and pages give nothing away
and a hidden profile is the same 404 as an unknown one. The company's slug is
compared as well, because it keeps the name the company signed up with.

Nobody checks that a company is who it says it is, so this does not stop
somebody who signs up under another name.

## Asking to talk

The same request can be an invitation to apply; what is different then is in
[talent-invitations.md](talent-invitations.md). The rules here hold for both.

A request is about one open advert. The email to the candidate names the
company and the advert; the message itself is only on the page, so that nobody
can send text of their own through the app's mail.

| Rule                                    | Value                          |
| --------------------------------------- | ------------------------------ |
| Requests of a company in 24 hours       | 20                             |
| Profiles a company opens in a day       | 200                            |
| Requests per candidate and advert       | 1, whatever became of it       |
| Time to answer                          | 14 days                        |
| After a no                              | 180 days without a new request |
| After a yes                             | no new request                 |
| Company suspended, or no advert is open | cannot search or ask           |

The numbers are in `app/domain/contact_requests.ts` and `start/limiter.ts`.

- **Yes** shares the name and the email address, and the phone number and the CV
  if they are ticked. The company gets copies, and its team an email without a
  name. No application is made.
- **No** shows the company "Not interested" and nothing else.
- **No answer** is all the company sees when a request ran out, when the
  candidate switched the pool off and when they hide from the company now.

Switching off takes the candidate out of the search at once and ends the
requests that wait for an answer. What was shared stays with the company until
the account is deleted; then the requests and the CV copies are deleted too.
[Labels](labels.md) the company put on a contact go at once when it does not find them in
the pool any more.

The search can also find people who say the same in other words, if they agreed
to that, see [semantic-matching.md](semantic-matching.md).

## Working on it

- `talent_profiles` holds a copy of what the search needs (`search_text`,
  `hidden_keys`, `withheld_tag_ids`). `refreshTalentProfile(userId, trx)` works
  it out again. The functions of `profile_service.ts` call it; code that writes
  to `candidate_profiles` or to the user's name has to call it too.
- To show something new to companies, add it to `PublicCandidate` and
  `publicCandidate`, to the test, and to the privacy page.
- Skills are matched by the slug of the tag, never by name. The search suggests
  tags of open adverts only, but finds any skill that is typed.
- Changes to the settings and to requests lock the user's row first, as changes
  to the profile do. Asking locks the company's row before it.
