# Open jobs on the company's own site

A company shows its open adverts on its own website: with a script tag, with a
frame, or from the same list as JSON. People read the advert and apply here. The
code to copy, in a light and a dark version with a preview, is on
**Company → Jobs on your own site** (`/employer/embed`), for the whole team.

Everything in the list is on the public pages already, so there is nothing to
switch on, and the addresses work for every company.

## For the website

### With a script

```html
<div>
  <a href="https://jobs.example.com/embed/12-acme">See our open jobs</a>
  <script async src="https://jobs.example.com/embed/jobs.js" data-company="12-acme"></script>
</div>
```

It goes where the list should be. The script puts a frame there and makes it as
high as the list. The link is for visitors whose browser or security policy stops
the script or the frame; the script takes it away once the list has loaded.

| Attribute      | What                                             |
| -------------- | ------------------------------------------------ |
| `data-company` | The company. Only the number counts              |
| `data-theme`   | `dark` for the dark version                      |
| `data-title`   | A name for screen readers instead of "Open jobs" |

The script needs its own tag. If a plugin of the website joins all scripts into
one file, leave this one out of it. In an app that builds its pages in the
browser (React and the like) a script tag in the content is often not run; use
the frame there.

### Without a script

```html
<iframe
  src="https://jobs.example.com/embed/12-acme"
  title="Open jobs"
  width="100%"
  height="600"
  frameborder="0"
></iframe>
```

`?theme=dark` is the dark version. The height is fixed, and a longer list
scrolls. In a frame with `sandbox`, allow `allow-top-navigation-by-user-activation`,
or the links do nothing.

### As JSON

`GET https://jobs.example.com/embed/12-acme/jobs.json`

```json
{
  "jobs": [
    {
      "id": 42,
      "title": "Baker",
      "url": "https://jobs.example.com/jobs/42-baker?via=site",
      "company": "Acme",
      "client": null,
      "location": "Berlin",
      "workplace": "hybrid",
      "employment_type": "full_time",
      "level": "mid",
      "salary": { "min": 40000, "max": 50000, "currency": "EUR", "per": "year" },
      "skills": [{ "name": "Bread", "required": true, "min_years": 2 }],
      "published_at": "2026-12-01T09:00:00.000Z",
      "ends_at": "2026-12-31T09:00:00.000Z"
    }
  ],
  "total": 1
}
```

The words are those of the [public API](public-api.md). `client` is set for
adverts that the people who run the board post for somebody else. The newest
advert comes first, at most 100 are listed, and `total` counts all. Fields may be
added. Ask with a plain `fetch(url)`: requests with headers of their own are not
allowed. Put titles into your page as text and not as HTML.

A company that does not exist is a 404.

### What a security policy has to allow

If the website sends a `Content-Security-Policy`, it needs the address of the
board in these places:

| Version | Directives                | If it is missing                  |
| ------- | ------------------------- | --------------------------------- |
| Script  | `script-src`, `frame-src` | The link stays                    |
| Frame   | `frame-src`               | The browser shows a blocked frame |
| JSON    | `connect-src`             | `fetch` fails                     |

With a policy of nonces or `strict-dynamic`, put the nonce of the page on the
script tag. The script needs no `unsafe-inline`, no `unsafe-eval` and nothing for
styles, and works with Trusted Types. Do not add an `integrity` attribute: the
file changes when the app is updated.

A page that sends `Cross-Origin-Embedder-Policy: require-corp` cannot show the
frame. Use the JSON there.

### How soon a change shows

The list and the JSON may be kept for **60 seconds** by browsers and proxies
(`LIST_SECONDS`). An advert that a moderator hides, that is closed or that ends is
gone from every list loaded a minute later. Its own page is gone, or says that it
is closed, at once. A list that somebody has open stays until they load the page
again. The script may be kept for an hour; it has no adverts in it.

## Who sees what

| State                                 | List                                                 |
| ------------------------------------- | ---------------------------------------------------- |
| Draft, closed, ended or hidden advert | Not in it (`Job.listed`, as in the search)           |
| Suspended company                     | Empty, the same page as for one without open adverts |
| The company's slug changes            | Nothing happens: the number in the address counts    |
| House company                         | The client line stands under the title               |

## Who came from there

The links end in `?via=site`. That is all there is while somebody reads: **no
cookie and nothing in the database**, and nobody counts views.

"Apply now" on such a page leads through `/jobs/:ref/apply/from-site`, which puts
the number of the advert into the session. The session cookie exists anyway, and
lasts for eight hours without a visit. So it survives signing in and creating an
account in the same browser. It keeps the last ten adverts.

The form then has a ticked box, "Tell Acme that I came from their own site".
`storeSource` writes `applications.source = 'company_site'` only if it is still
ticked **and** the session knows about it. The company sees "Came from: Your own
site" on the application, the candidate sees that they do, and `/employer/embed`
has the count for the last six months, the period that
[the page about hiring](hiring-analytics.md) starts with. That page itself is
about time in stages and does not split by source.

- **Not proof.** Whoever passes the address with `?via=site` on brings people who
  count as coming from the site.
- **Referrals** ([referrals.md](referrals.md)) are something else: a person gets
  credit. Both can be true of one application, and neither changes the other.
- An application that comes from an invitation has no source.
- No score, order, filter or CSV file reads it, and the public API does not have
  it: the form speaks only of the application here.
- It is cleared when the account is deleted.

## Framing, sessions and CORS

All pages refuse to be framed (`X-Frame-Options: DENY` and `frame-ancestors
'none'`). `GET /embed/:company` is the one exception. It has no `X-Frame-Options`,
since that header cannot say "everybody", and `frame-ancestors *`.

- `app/services/framing.ts` has the only function that allows framing. A test
  asks every GET route as a guest, candidate, employer and admin and fails when a
  second one can be framed. The policy is on in tests for that.
- Error pages for addresses without a route do not pass through shield, so
  `refuseFraming` in the exception handler sets both headers there.
- Below `/embed` there is no session, no cookie, no CSRF token and nobody signed
  in: `not_on_api.ts` leaves those middlewares out, as for `/api`. The page is a
  small Edge view without Inertia, so it cannot share anything about a user.
- Its policy is `default-src 'none'` with the hash of its one style and its one
  script. The script tells the page around it a height in pixels and nothing else.
- `/embed/jobs.js` defines no globals and puts no text or HTML into the page. It
  believes only messages from its own frame, and only a number.

**CORS.** The public API has none, because its token opens everybody's
applications and must not be in a browser. The JSON list needs no token and holds
what anybody can read here, so it answers `Access-Control-Allow-Origin: *`. It
does not allow credentials and does not look at any. `config/cors.ts` still allows
no other site; the header is set in `embedHeaders` for `/embed` only.

There is no rate limit, as on the other public pages: a limit would have to store
the addresses of people who visit somebody else's website.

## Routes, columns and tests

| Method | Path                         | What                                          |
| ------ | ---------------------------- | --------------------------------------------- |
| GET    | `/embed/:company`            | The list for a frame, `?theme=dark`           |
| GET    | `/embed/:company/jobs.json`  | The list as JSON                              |
| GET    | `/embed/jobs.js`             | The script, the same for all companies        |
| GET    | `/jobs/:ref/apply/from-site` | Note where somebody came from, go to the form |
| POST   | `/jobs/:ref/apply`           | Also `fromSite`: tell the company             |
| GET    | `/employer/embed`            | Code to copy, preview, count                  |

- `applications.source`: `company_site` or null.
- No new variables. The addresses in the code come from `APP_URL`.
- What is sent to other sites is in `resources/embed/` and
  `resources/views/embedded_jobs.edge`.
- Tests: `tests/functional/embedded_jobs.spec.ts` and
  `tests/unit/embedded_jobs.spec.ts`.
- Demo: every fourth applicant of Harbour Analytics came from its site.
