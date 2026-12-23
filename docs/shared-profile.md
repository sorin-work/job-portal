# A profile to share

A candidate makes a link that shows a part of their profile to whoever has it,
without an account. They choose for each link what it shows and when it ends, and
see how often it was opened.

With the demo data, sign in as `priya.nair@example.com` (password
`demo-password`), open the profile and "Make a link to share" at the end of it.

## What can be on the page

| Part                | Usually         | Notes                                                                             |
| ------------------- | --------------- | --------------------------------------------------------------------------------- |
| Name                | first word only | Or the whole name, or none                                                        |
| Headline            | on              |                                                                                   |
| Skills              | on              | With level and years                                                              |
| Experience          | off             | Titles, employers, places, months                                                 |
| What I did in a job | off             | The descriptions, which say the most                                              |
| Education           | off             |                                                                                   |
| Availability        | off             | Only while open to work. Without minimum pay, also a shared one, and work permits |
| Skill tests         | off             | Passed, valid and shown to companies, with the month                              |
| Identity checked    | off             | The month, while the name on the document is the name on the profile              |
| GitHub account      | off             | Only accounts the person signed in to. Other links of the profile never are       |
| A line of their own | empty           | 160 characters of plain text                                                      |

Never: email, phone, minimum pay, CV, the text "About you", the city, interviews,
scores, applications and to whom they went.

`sharedProfile` in `app/domain/shared_profile.ts` is the only way out. It takes
what could be shown (`ShareableFacts`, made by `factsOf` in
`app/services/profile_sharing.ts`), the choice, the line and the last day, and
returns what goes out, field by field. The public page calls it on the server and
the form in the browser, and both show the result with the same component
(`inertia/components/shared_profile.tsx`), so the preview cannot differ.

- A part that is off looks like one there is nothing to say about. The page never
  says that somebody holds something back, has no test or was not checked.
- What this site has checked stands in a box of its own, with what the check is
  worth. Everything else is below "What they say about themself", with the
  sentence that nobody checked it.
- The page is worked out when it is opened. A change of the choice or the profile,
  a test that runs out or is not shown any more, and an identity check that does
  not hold after a change of the name are there with the next visit.
- "Names differ", which companies see on an application, is not shown here. The
  page says nothing about identity then.

## Texts, and people with bad intentions

Anybody can make an account, and the page has the name of this site on it. So it
must be of no use to somebody who wants to lead others into a trap:

- Nothing people write becomes a link. The only links are confirmed accounts at
  github.com.
- The line is there to answer to, so it takes an email address or a phone number
  and refuses web addresses (`lineProblem`). It is limited to 160 characters.
- In the texts of the profile email addresses, phone numbers and web addresses are
  replaced by `[removed]`, by the code that does it for the talent pool
  (`app/domain/mask.ts`). A company called `booking.com` keeps its name. Where the
  whole name is not shown, it is taken out of the texts as well. This finds the
  usual ways to write them and not every trick, and the form says so.
- Making and changing links needs a confirmed email address or is limited, see
  below, and ten links work at the same time.
- There is no button to report a page: the site has no queue for anything but
  adverts. Whoever runs it and gets a complaint ends the link with its address:

  ```bash
  node ace shared:end https://jobs.example.com/shared/9Xk...
  ```

  It prints the number of the account, and does not stop the account from making
  another link.

## The address

`/shared/<token>` with 192 random bits. The database has

- a SHA-256 hash, by which the link is found, and
- the token encrypted with `APP_KEY`, so that its owner can copy it again. With
  the hash alone people would make another link each time they need it, and the
  forgotten ones would stay open. Whoever has only a copy of the database can
  open nothing.

After a change of `APP_KEY` the links go on working, but the list cannot show their
addresses any more and says so.

A link that was ended, ran out, belonged to a deleted account or never existed gets
the same page with status 404: they are the same query with the same empty answer.

A link lasts 30 days if nobody chooses otherwise and 180 at most, counted from the
day it is saved, so the last day can be moved again and again. It works until
midnight UTC. When it is ended or has run out, the hash, the token and the line are
deleted, and 30 days later the rest. It cannot be switched on again. The scheduler
(`tidyShares`) does the clean-up; a link stops on time without it.

## What goes along with the page

`app/middleware/shared_profile_middleware.ts` is around everything below `/shared/`:

| Header            | Value                          | Why                                                                                                                 |
| ----------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `Referrer-Policy` | `no-referrer`                  | Shield sets none. Browsers then tell other sites only the domain, but requests to this site carry the whole address |
| `X-Robots-Tag`    | `noindex, nofollow, noarchive` | Also as a tag in the page. Not in `robots.txt`: a search engine that may not look cannot read that it should not    |
| `Cache-Control`   | `private, no-store`            | A change has to be there at once, and no proxy may keep a page that has ended                                       |
| `Set-Cookie`      | taken away                     | A visitor gets no cookie. The session is read to know the owner, and nothing it wants to write is sent              |

Everybody gets the page of a stranger, also when signed in: the props that other
pages have about the reader are empty. Titles and descriptions for link previews
have no name in them.

If a proxy in front of the app writes a log of addresses, leave `/shared/` out of
it, or the log holds the links and who opened them.

## Counting

One number per link (`visits`), raised by one. No address, no browser, no time, and
the table has no `updated_at`, which would be the time of the last visit.

- The owner does not count while signed in, in this browser.
- Programs that say what they are in their user agent do not count: previews in
  chats, search engines, scripts. Neither do requests for headers only and pages a
  browser fetches in advance (`countsAsVisit`). The user agent is looked at and
  forgotten.
- Everything else counts, each time. Programs that check links in emails often
  pretend to be a browser, so they count, and the page of the owner says so.

## Limits

| What                        | Limit                                                | Key     |
| --------------------------- | ---------------------------------------------------- | ------- |
| Making and changing links   | 60 an hour                                           | account |
| Addresses that lead nowhere | 30 in 10 minutes, then nothing below `/shared` opens | IP      |

Only misses are counted (`start/limits/shared_profiles.ts`), so the IP address of
somebody who looks at a page that exists is not stored, not even for the limit.
Ending a link has no limit.

## Routes

| Route                          | Who                                     | What                               |
| ------------------------------ | --------------------------------------- | ---------------------------------- |
| `GET /shared/:token`           | Everybody                               | The page, or 404                   |
| `GET /profile/shared`          | The candidate                           | Their links, with those that ended |
| `GET /profile/shared/new`      | The candidate, with a confirmed address | The form with the preview          |
| `POST /profile/shared`         | The candidate, with a confirmed address | Make a link                        |
| `GET /profile/shared/:id`      | The candidate                           | The form for a link that works     |
| `PUT /profile/shared/:id`      | The candidate                           | Change it                          |
| `POST /profile/shared/:id/end` | The candidate                           | End it                             |

Companies and admins have no page about any of this.

## Table

`profile_shares`:

| Column         | What                                                                               |
| -------------- | ---------------------------------------------------------------------------------- |
| `user_id`      | Deleted with the account                                                           |
| `name`         | "For the agency", for the owner only                                               |
| `token_hash`   | SHA-256, unique. Null once it is over                                              |
| `token_sealed` | The token, encrypted. Null once it is over                                         |
| `shows`        | `{ name: 'full' / 'first' / 'none', headline: true, ... }`. What is missing is off |
| `line`         | The line of their own. Null once it is over                                        |
| `ends_on`      | The last day, UTC                                                                  |
| `ended_at`     | When it was ended or ran out. A check ties it to the two token columns             |
| `visits`       | How often it was opened                                                            |
| `created_at`   |                                                                                    |

To add a part: a key in `SHARE_PARTS`, a field in `ShareableFacts` and
`SharedProfile`, a line in `sharedProfile`, and the test "with everything on". Links
that exist have it switched off.

## Known limits

- A page that was printed, copied or photographed is out of reach. The form, the
  list and the copy on paper say so.
- "Identity checked" is about the holder of the account. It does not say who sent
  the link, and the page says that.
- A GitHub account, an employer or a school can lead to a name that was left out.
