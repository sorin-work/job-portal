# Operations

## Services

`docker compose up --build` starts four containers in the `job-portal`
project:

| Service     | What                                                        | Host port      |
| ----------- | ----------------------------------------------------------- | -------------- |
| `db`        | PostgreSQL 17, data in the `db-data` volume                 | 127.0.0.1:5462 |
| `mailpit`   | Catches every email the app sends; web UI only              | 127.0.0.1:8032 |
| `app`       | The web app; runs migrations (and the demo seeder) on start | 127.0.0.1:4432 |
| `scheduler` | `node ace scheduler:work`: expires adverts, sends alerts    | none           |

All ports are bound to 127.0.0.1. `docker compose down -v` removes the
database and the uploaded CVs.

## Periodic work

`scheduler:work` runs every 15 minutes (`--every <minutes>` to change it):

1. `jobs:expire`: published adverts past `expires_at` become `expired`.
   Search hides them by date already, so a late run only delays the status
   change on the employer side.
2. Contact requests that nobody answered in 14 days become `ended`. The pages go
   by the date already.
3. `alerts:send`: every alert that is due (a day or a week after its last
   run, with an hour of slack) gets an email with up to 20 new matching
   adverts. Alerts with nothing new send nothing but still move their window.
4. Written interviews that nobody finished are closed once their time is up,
   and the team gets an email. Opening one does the same, so this has no
   command of its own.

5. `identity:refresh`, when identity checks are on: asks the provider about
   checks without a result and has it delete the sessions of deleted
   accounts. See [identity.md](identity.md).

The commands can also be run by hand, for example from cron:
The two commands can also be run by hand, for example from cron: 3. Suggestions read from CVs that nobody decided on for a week are deleted.

The first two can also be run by hand, for example from cron: 4. Finished interviews get their [scorecard](scorecards.md), if there is a
model for it. This comes last because a model can take minutes per
interview; a round starts no new one after ten minutes.

The two commands can also be run by hand, for example from cron:

```bash
docker compose exec app node ace jobs:expire
docker compose exec app node ace alerts:send
docker compose exec app node ace identity:refresh
```

Running two schedulers at once does no damage, but the alert loop is not
locked, so two instances could send the same digest twice.

## Uploaded files

CVs live under `STORAGE_PATH` (`/app/storage` in the container, the
`uploads` volume). Back it up together with the database: an application
row without its file shows no CV, a file without a row is never served.
Deleting a CV from the profile removes the file; an application keeps its
own copy until the candidate deletes their account.

## Email

The app sends mail over SMTP (`SMTP_HOST`, `SMTP_PORT`, optional
`SMTP_USERNAME` and `SMTP_PASSWORD`). In compose that is mailpit, so nothing
leaves the machine. Emails are queued in memory and sent right after the
request; if the process stops in between, the email is lost. A real queue is
on the roadmap.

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
archive into the volume before starting the app.

## Demo data

`SEED_DEMO=true` (the compose default) runs `database/seeders/demo_seeder`
after the migrations. It does nothing once `demo@example.com` exists, so
restarts keep your changes. `docker compose down -v` and a new start give a
fresh copy. Turn it off for anything that is not a demo.
