# Adverts of our own

Whoever runs the board can post adverts too, for themselves or for a client
who has no account here. They belong to the _house company_: an ordinary row
in `companies` with `is_house` set. Search, applications, interviews and the
audit log count on every advert having a company, so there is one here too
and nothing had to learn about adverts without a company.

An admin sets it up on `/admin/house`: a name, a website, a location and a
few words. After that the admins work in the normal employer area, and a bar
below the navigation says for whom.

## Who works for it

`app/services/company_people.ts` is the one place that knows who the people
of a company are. Nothing else should read `company_members` to find out.

- `peopleOf(companyId)`: everybody with id, email, name, role, seat and `isAdmin`.
  For the house company that is every admin, as an owner, and the people who
  were invited.
- `mailAddressesOf(companyId, topic, about, { needs, trx })`: where a mail to the
  company goes: to those who may deal with it and can open what it is about.
- `seatOf(user)`: the company somebody works for in the employer area, and what
  they may do there. `EmployerMiddleware` puts it on the context. The roles are in
  [team-roles.md](team-roles.md).
- `mayOpenApplication`, `mayOpenAdvert`, `mayFor`: for the few pages outside the
  employer area that show more to a company's own people (drafts, CV files).
- `houseCompany()`: the house company, or null.

Admins have no row in `company_members`: becoming an admin or no longer being
one is all it takes. `ctx.membership.id` is null for them. An admin works for
the house company and for no other, also when the account has a membership from
before it became an admin. A record of another company is the same 404 for an
admin as for any other company, and so is another company's CV file.

Before the company is set up, everything under `/employer` sends an admin to
`/admin/house`, and nothing is done; a request for JSON gets a 403.

Employer accounts can be invited to the house company like to any other, from
its company page. They see its adverts and applicants and nothing of the
moderation. Admins are not invited, they are there already.

## What cannot happen to it

| What                              | Why not                                                                                             |
| --------------------------------- | --------------------------------------------------------------------------------------------------- |
| A second one                      | A partial unique index on `companies (is_house)`                                                    |
| Being suspended                   | The action refuses, the button is gone, and a check on the table would stop it                      |
| An admin leaving it               | There is no membership to give up; the page has no button and the route refuses                     |
| Being left without an owner       | Every admin is one. So the last invited owner may leave, get another role or delete the account     |
| Its adverts closing with a member | Other companies close theirs when the last member's account goes; this one has its admins           |
| Going with an admin's account     | No row of it hangs on an admin. The app does not delete admin accounts; by hand in SQL it holds too |

There is no way to turn an existing company into the house company, or back.

## The client line

`jobs.client` holds what comes after the "for": "a logistics company in
Rotterdam". `cleanClient` in `app/domain/house.ts` takes away a "for" that
somebody typed. Only the house company has the field; what another company
sends is dropped.

It shows under the company's name on the advert, in every list of adverts, in
job alerts, on the application form and on the candidate's pages. The advert
adds that applications go to the house company and that the client has no
account. In the structured data the `hiringOrganization` stays the house
company, with the line as `disambiguatingDescription`. Square-bracket gaps in
it keep an advert from being published, like elsewhere in the text.

The words of the line are not part of the full-text search.

Visitors see the mark "Runs this site" (`HOUSE_MARK`) next to the name of the
house company, so another company with the same name does not pass for it.

## Mail

What the members of a company get by email goes to all admins and to the
people who were invited, as far as their role lets them open it. Each admin can turn off a kind for themselves on
`/admin/house`:

| `topic`        | What                                                                                               |
| -------------- | -------------------------------------------------------------------------------------------------- |
| `applications` | New and withdrawn applications, answers to offers, places in projects, referral rewards to confirm |
| `interviews`   | A written interview is over, or somebody asks for a person                                         |
| `contacts`     | Somebody from the talent pool said yes                                                             |
| `work`         | Weeks of contractors that wait for approval                                                        |
| `adverts`      | An advert ends soon; a moderator hid or showed one again (owners)                                  |

A row in `house_mail_mutes` means "not this one", so a new admin gets
everything until they say otherwise. It means that the news does not concern them
at all: no email and nothing at the bell. How the rest arrives, at once, in a daily
summary or only at the bell, is chosen like by everybody else, see
[notifications.md](notifications.md). When a kind has nobody left, because all
admins turned it off and nobody was invited, all admins get it: an application
nobody hears of is worse than a mail somebody did not want.

## Moderation

Reports about its adverts arrive with the others on `/admin/reports`. The page
says that the advert is the board's own, and whether the admin who looks at it
wrote it. With a single admin nobody else could decide, so it warns and does not
refuse. The people of the house company cannot report its adverts, like those
of any company.

One person can moderate and hire, so the audit log keeps the two apart by the
name of the action. What is done as an admin starts with `admin.`, everything
else an admin does is work for the house company. `adminHat` in
`app/domain/audit.ts` says which; the log shows it below the name, and
`/admin/audit?hat=moderation` and `?hat=hiring` filter by it. **A new action of
an admin has to start with `admin.`**

A decision about the board's own advert has `ownAdvert: true` in its details.
Dismissed reports show in the activity of the house company as well. Other
companies are not told that there were any.

## Routes

| Method | Path                | What                                                   |
| ------ | ------------------- | ------------------------------------------------------ |
| GET    | `/admin/house`      | The set-up form, or the company and one's own mail     |
| POST   | `/admin/house`      | Set it up: `name`, `website`, `location`, `about`      |
| PUT    | `/admin/house/mail` | `topics`: the kinds of mail this admin wants           |
| GET    | `/admin/audit`      | `?hat=moderation` or `hiring`: what admins did as what |

Admins only; a 404 for everybody else. Editing the company, inviting people,
adverts and applicants are the routes under `/employer`.

## Tables

- `companies.is_house`: at most one row has it (`companies_one_house_idx`), and
  that row cannot be suspended (`companies_house_not_suspended`).
- `jobs.client`: up to 120 characters, null for every other company.
- `house_mail_mutes`: `user_id` and `topic`, together the key. Goes with the
  account.

## Demo

The demo data has the house company _Job Portal_ with the advert "Warehouse
Shift Planner", for a logistics company in Rotterdam. Sign in as
`admin@example.com` and open "Our adverts".
