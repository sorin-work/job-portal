# Operations

## Services

`docker compose up --build` starts five containers in the `job-portal`
project:

| Service     | What                                                        | Host port      |
| ----------- | ----------------------------------------------------------- | -------------- |
| `db`        | PostgreSQL 17 with pgvector, data in the `db-data` volume   | 127.0.0.1:5462 |
| `mailpit`   | Catches every email the app sends; web UI only              | 127.0.0.1:8032 |
| `app`       | The web app; runs migrations (and the demo seeder) on start | 127.0.0.1:4432 |
| `worker`    | `node ace background:work`: emails, CV reading, scoring     | none           |
| `scheduler` | `node ace scheduler:work`: expires adverts, queues alerts   | none           |

All ports are bound to 127.0.0.1. `docker compose down -v` removes the
database and the uploaded CVs.

`db` is `postgres:17-alpine` with pgvector added (`docker/db`). Volumes made
with the plain image work as they are; do not put a Debian image on them. See
[semantic-matching.md](semantic-matching.md#pgvector).

Coding exercises are off by default.
`CODE_RUNNER=sandbox docker compose --profile code-runner up -d --build` starts
the runner; read "What the runner is trusted with" in
[coding-exercises.md](coding-exercises.md) before doing that on a shared host.

## Periodic work

`scheduler:work` runs every 15 minutes (`--every <minutes>` to change it):

1. `jobs:expire`: published adverts past `expires_at` become `expired`.
   Search hides them by date already, so a late run only delays the status
   change on the employer side.
2. Companies are reminded of adverts that end soon.
3. Interviews that nobody finished are closed once their time is up,
   and the team gets an email. Opening one does the same.
4. Contact requests that nobody answered in 14 days become `ended`. The pages
   go by the date already.
5. `alerts:send`: every alert that is due (a day or a week after its last
   run, with an hour of slack) gets an email with up to 20 new matching
   adverts, put into the queue. Alerts with nothing new send nothing but still move their window.
6. `identity:refresh`, when identity checks are on: asks the provider about
   checks without a result and has it delete the sessions of deleted
   accounts. See [identity.md](identity.md).
7. Suggestions from CVs, GitHub and LinkedIn that nobody decided on for a week
   are deleted.
8. Coding exercises left open are closed, and the tests of hand-ins that had to
   wait for the runner are run.
9. Recordings nobody came back to for a day, and files without a row, are
   deleted. The scheduler needs the uploads volume for that.
10. Unfinished video uploads after a day, answers that were not sent in time,
    videos 90 days after they were sent, and files without a row are deleted.
11. Counts of calls to AI models are deleted after thirteen months.
12. Skill tests whose time is up are ended.
13. Finished interviews without a [scorecard](scorecards.md) are queued for
    scoring, at most 20 a round. Companies whose AI budget is used up are passed
    over, and the others are not held up.
14. Booked talks get a reminder the day before, and people who left a company are
    taken out of its talks. See [talks.md](talks.md).
15. Offers whose time is up become `expired` and the team gets an email;
    candidates are reminded once about two days before. Accepted offers of
    deleted accounts go after ten years. See [offers.md](offers.md).
16. Contractors are reminded on Monday, by their own time zone, of a week that is
    not submitted, and companies are told about hours to approve.
17. The payment provider is asked about payments and payouts that no event has
    settled, and the ledger is checked. See [payments.md](payments.md).
18. Offers of a place in a project that nobody answered in time end.
19. Companies are asked, once per hire, if somebody who came through a referral
    is still there when the promised time is over.
20. The log of webhooks is deleted after thirty days, old signing secrets after
    one, and deletions a webhook has not accepted are sent again once a day.
21. Vectors for matching by meaning are brought in line with open adverts and
    consents, and what is missing is queued.
22. Companies are reminded of [requests to look again](look-again.md): once three days
    before the answer is due and once after it.
23. Unfinished forms about applicants are deleted when their writer no longer works for
    the company, and counts of practice interviews once their month is over.
24. Daily summaries of [notifications](notifications.md) leave at the first round after
    08:00 in the reader's time zone, and items at the bell are deleted after 90 days.
25. Teams are reminded once, after three days, of an applicant who waits for an answer to
    "I would rather talk to a person". See [adjustments.md](adjustments.md).
26. The payment provider is asked about the [subscriptions](plans.md) of companies, and
    those of companies without people are ended.
27. If work has been due for ten minutes and no worker does it, an error is
    logged.

The three with a name can also be run by hand, for example from cron:

```bash
docker compose exec app node ace jobs:expire
docker compose exec app node ace alerts:send
docker compose exec app node ace identity:refresh
```

Running two schedulers at once does no damage: an alert or a reminder is claimed
in the transaction that queues its email.

After changing the model or the prompt for scoring, check whether the scores
depend on who seems to write. It asks before it spends anything:

```bash
docker compose exec app node ace scores:check
```

## Invoices and payments

Invoices need no settings. To take payments set `PAYMENTS_PROVIDER` and read
[payments.md](payments.md), "Setting up Stripe" and "Before real money moves": the
code for Stripe has never talked to Stripe.

- `node ace ledger:check` ends with code 1 when the ledger does not add up. Run it
  from your monitoring. The scheduler checks as well and logs
  `the ledger does not add up`.
- Look at the page Money when admins get an email about it.
- Never delete rows of `invoices` or `ledger_*` by hand; the database refuses it.

## Plans

Off unless `BILLING_PROVIDER` is set. Set the limits in `config/plans.ts` first: those in the
code are examples. An error "a company pays a price that belongs to no plan" means that an
id is missing in `STRIPE_BILLING_PRICE_...`. End all subscriptions at Stripe before unsetting
it; the app does not. See [plans.md](plans.md).

## Roles in a team

Migration 1783171000000 turns every `member` into a `recruiter`. Rolling it back **removes
hiring managers and interviewers from their companies**, because the version before would
show them everything.

## Outgoing connections

Behind a firewall, channels need `hooks.slack.com` and `*.api.powerplatform.com`, port 443.

## The app key

`APP_KEY` signs cookies and links and encrypts the keys of language models and the
secrets of webhooks. After changing it people have to sign in again, admins and
companies have to enter the keys of their models again, and owners have to make new
secrets for their webhooks and enter the addresses of their channels in Slack and Teams
again.

## A proxy in front

It must not add `X-Frame-Options` or `frame-ancestors` of its own to `/embed/`, or
companies cannot show their list on their site. It may cache `/embed/` as the headers
say: 60 seconds for lists, an hour for the script.

## Uploaded files

CVs live under `STORAGE_PATH` (`/app/storage` in the container, the
`uploads` volume). Back it up together with the database: an application
row without its file shows no CV, a file without a row is never served.
Deleting a CV from the profile removes the file; an application keeps its
own copy until the candidate deletes their account. Recordings of interviews lie
in `recordings` below it, videos in `videos`: plan for about 75 MB per applicant
who answers three questions at full length. All instances and the scheduler need
the same folder.

A proxy that sets `Permissions-Policy` has to leave
`camera=(self), microphone=(self)`.

## Email

The app sends mail over SMTP (`SMTP_HOST`, `SMTP_PORT`, optional
`SMTP_USERNAME` and `SMTP_PASSWORD`). In compose that is mailpit, so nothing
leaves the machine. Emails wait in the table `background_jobs` until a worker has
sent them; one that fails is tried again after 1, 5 and 30 minutes and then
listed on `/admin/background`. See [background-jobs.md](background-jobs.md).

The calendar files of talks name `MAIL_FROM` as the organizer, so keep that address
stable.

## Health

`GET /healthz` answers `{"ok":true}` when the database answers, 503
otherwise. The compose health check uses it.

## Backups

There is no backup service in the compose file. A dump of the database and
a copy of the uploads volume, taken together, is enough:

```bash
docker compose exec -T db pg_dump -U jobportal -Fc job_portal > job_portal.dump
docker run --rm -v job-portal_uploads:/data -v "$PWD":/backup alpine \
  tar czf /backup/uploads.tgz -C /data .
```

Restore with `pg_restore --clean` into an empty database and unpack the
archive into the volume before starting the app. Restoring into a server without
pgvector reports one error, for `CREATE EXTENSION vector`, and restores the rest;
matching by meaning is off there.

## Demo data

`SEED_DEMO=true` (the compose default) runs `database/seeders/demo_seeder`
after the migrations. It does nothing once `demo@example.com` exists, so
restarts keep your changes. `docker compose down -v` and a new start give a
fresh copy. Turn it off for anything that is not a demo.

One closed advert of Harbour Analytics, "Customer Support Engineer", has thirty-six
applicants with histories of five months, for the page about where hiring gets stuck.

Every fourth of them came from the company's own site.

`demo@example.com` and `candidate@example.com` have something at the bell. Harbour
Analytics has one person in each role: `demo@`, `recruiter@`, `manager@` and
`interviewer@example.com`.
