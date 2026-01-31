# Architecture

One AdonisJS 6 application serves both the HTML and the data. Pages are
React components rendered by Inertia.js: the first request gets an HTML
page with the page's props embedded, later navigation fetches the props as
JSON and swaps the component. There is no separate API for the web UI.

```
browser ── HTTP ──> AdonisJS (routes, middleware, controllers)
                       │   Lucid models ──> PostgreSQL
                       │   mail ──> SMTP (mailpit in development)
                       └── Inertia ──> React pages in inertia/pages
```

## Where code lives

| Path              | What                                                  |
| ----------------- | ----------------------------------------------------- |
| `start/routes.ts` | Every route, grouped by area and middleware           |
| `app/controllers` | Thin controllers: validate, load, authorise, render   |
| `app/domain`      | Pure functions without framework imports, unit tested |
| `app/services`    | Code that needs the database or the framework         |
| `app/models`      | Lucid models                                          |
| `app/validators`  | VineJS schemas                                        |
| `app/middleware`  | Auth, email verification, employer area               |
| `inertia/pages`   | One React component per page                          |
| `resources/views` | The HTML shell and the email templates (Edge)         |

The React pages import labels and small helpers from `app/domain` through
the `@domain` alias, so the browser and the server use the same lists.

## Requests in the employer area

`EmployerMiddleware` loads the signed-in user's membership and company and
puts them on the context. Controllers below `/employer` look everything up
through `ctx.company`, so a record of another company is not found (404)
rather than refused.

## SEO

Job and company pages get their title, description, canonical link and
robots tag rendered into the HTML by the Edge layout, from the `meta` view
prop the controllers pass to `inertia.render`. Open adverts also carry
schema.org `JobPosting` data. `/sitemap.xml` lists open adverts and their
companies. The React app itself is rendered in the browser.
