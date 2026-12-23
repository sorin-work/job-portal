# Background jobs

Emails, reading CVs and scoring interviews do not happen in the request that
asks for them. The request adds a row to the table `background_jobs`, and a
worker does the work. There is no Redis and no queue library: a few hundred
jobs a day are nothing for PostgreSQL, and a job can be part of the same
transaction as the change it belongs to.

## Where the worker runs

| How the app runs     | Who works                                                                           |
| -------------------- | ----------------------------------------------------------------------------------- |
| `npm run dev`        | The web process itself, nothing else to start                                       |
| `docker compose up`  | The service `worker` (`node ace background:work`); the web process has it off       |
| Anything of your own | The web process, unless `WORKER_IN_WEB=false`. Then run `node ace background:work`. |

Any number of workers can run at once, in one or many processes. The scheduler
adds jobs and runs none; its own periodic work is in
[scheduler.md](scheduler.md). When work has been due for ten minutes and nobody
does anything, the scheduler logs an error on every round and
`/admin/background` says so at the top.

| Variable        | Default            | What                                                                      |
| --------------- | ------------------ | ------------------------------------------------------------------------- |
| `WORKER_IN_WEB` | `true`             | `false` keeps the web process out of it                                   |
| `LLM_PARALLEL`  | by address: 1 or 3 | How many jobs may ask one connection of a language model at the same time |

A worker takes up to four quick jobs at once, such as emails. Jobs that ask a
model do not count towards these four; they have the limit of their connection.

## The life of a job

1. **waiting** until `run_at`. Those with low priority go last.
2. **running**: claimed with `FOR UPDATE SKIP LOCKED`, so two workers never
   take the same one. The claim holds for 90 seconds and is renewed every 15.
3. **done**: the payload is deleted at once, the row after a day.
4. After an error **waiting** again, after the pauses its kind asks for.
   Emails: 1, 5 and 30 minutes.
5. **failed** after the last try. An admin can try it again on
   `/admin/background`; after two weeks the row is deleted.

A worker that dies stops renewing its claim, and after 90 seconds at most
another one takes the job over. That counts as a try, so that a file that
crashes the process does not do so for ever.

On SIGTERM a worker takes nothing new and gives what it has begun 20 seconds.
What is not done by then is left to its claim like after a crash, but the try
does not count: a deploy is not the job's fault. Give the container more than
20 seconds to stop (`stop_grace_period` in the compose file).

### When an email can arrive twice

Jobs run at least once. An email is sent and then marked as sent. If the
process dies in the moment between the two, or the database is away for longer
than the few seconds in which marking is tried again, the next worker sends it
a second time. The other way round would lose emails in the same moment, and
a missing rejection or password link is worse than a second one. Both copies
have the same `Message-ID`, by which many mail servers and programs recognise
a duplicate. `node ace serve` kills the process hard when a file changes, so
in development this is a little less rare.

## The limit per model

A job of a kind with a `purpose` runs in the lane of the connection which that
purpose has at that moment. All workers together run at most `limit` jobs of a
lane: one for an address on this machine or in this network (`localhost`, a
name without a dot such as `ollama`, `*.internal`, `*.local`, private
addresses), three for any other. `LLM_PARALLEL` replaces both.

- Purposes with the same connection share its limit. Two connections to the
  same server do not.
- Only jobs count. An interview and drafting an advert ask the model while a
  person waits, and do not queue.
- When a worker dies in the middle of a call, its place in the lane is free
  again when the claim runs out.
- Messages to webhooks have a lane of their own, five at a time, so that a slow
  receiver does not hold up emails. See [public-api.md](public-api.md#events).
- What the scheduler wants scored has low priority. A candidate waiting for
  their CV and a click on "score now" go first.

## What is stored

| Column                                 | What                                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `kind`                                 | `mail`, `cv_import`, `scoring`, `vectors` and so on, see `kinds.ts`                               |
| `payload`                              | What to do with which record, null when done                                                      |
| `key`                                  | Two unfinished jobs never share one; null for most                                                |
| `user_id`                              | Whose data it is about. No foreign key, see the migration                                         |
| `status`, `priority`                   | Above; a priority below zero is low                                                               |
| `attempts`, `run_at`                   | Tries so far, and not before when                                                                 |
| `last_error`                           | Names and codes such as `EENVELOPE 550`, never the message: mail servers repeat the address in it |
| `claim_token`, `claimed_until`, `lane` | Who works on it, until when, on which connection                                                  |

A payload has ids, not copies: an email is made from what the database says
when it is sent. The two secrets, the links to reset a password and to join a
company, are encrypted with the app key, so a copy of the database opens no
account. The one text in a payload is the reason a moderator gave, as it was
given.

Deleting an account deletes the jobs with its `user_id`. Other jobs may name
one of its records by id; they find it gone or anonymous and end quietly.

## Emails

`mail.sendLater(new SomeMail(...))` works as before, and queues. With a
transaction the email is sent only if it commits:

```ts
await mail.sendLater(new ApplicationStatusNotification(application, company, to), { client: trx })
```

An email is left out when it has become pointless by the time it is its turn:
the application is anonymous, the address confirmed, the link used or
replaced, the advert closed, the request answered.

To add one, extend `QueuedMail` instead of `BaseMail`:

```ts
export default class SomethingNotification extends QueuedMail {
  readonly queueName = 'something'

  // Optional: the account it goes to, whose deletion deletes it.
  get userId() {
    return this.user.id
  }

  toQueue() {
    return { userId: this.user.id } // ids; secrets through seal()
  }

  static async fromQueue({ userId }: { userId: number }) {
    const user = await User.find(userId)
    return user ? new SomethingNotification(user) : null // null: nobody to send it to
  }

  prepare() {
    /* as ever */
  }
}
```

and add its name to `MailName` and `MAILS` in `app/services/mail_queue.ts`, and its
kind to `MAIL_KINDS` in `app/domain/mail_kinds.ts`: whether people may switch it off,
and whether it is at the bell, see [notifications.md](notifications.md). A
class that still extends `BaseMail` is sent from memory, as before: it works,
and a restart loses it. A test in `tests/functional/background_jobs.spec.ts`
fails for those, and another one compares every email before and after the
queue; add yours to its list.

## Adding a kind of job

1. Define it next to the code that does the work:

   ```ts
   export const transcribeJob = defineJob<{ answerId: number }>('transcribe', {
     purpose: 'interview', // only if it asks a model: the limit of that connection
     retryAfter: [1, 10], // minutes; [] for a single try
     async run({ answerId }) {
       const answer = await Answer.find(answerId)
       if (!answer || answer.transcript) return // gone, or done by a worker that died
       ...
     },
   })
   ```

2. Add the name to `JobKind` and a line to `KINDS` in
   `app/services/background/kinds.ts`. Forgetting one is a type error.
3. Add jobs where the work used to start:

   ```ts
   await transcribeJob.add({ answerId }, { client: trx, userId, key: `transcribe:${answerId}` })
   ```

`run` must cope with a record that is gone, by returning, and with running
twice. Throw to be tried again. If a person should see what went wrong, catch
it and write it on the feature's own record, as the CV import does: the job is
then done, and the person decides about another try. A kind needs no heartbeat
or "was it interrupted" of its own, because the claim is that.

Work that used to be a set of promises in memory (`inBackground(...)`) becomes
`add()`, and its `...Settled()` in the tests becomes `drainJobs()`.

### Waiting for a job on a page

There is no route of its own. A page asks for its own props again
(`usePoll(2000, { only: [...] })`), and its controller uses
`underway(key)`: `'waiting'`, `'running'`, or null when the job is over. How it
went is on the feature's record. That way the page's own authorisation counts,
and nobody can ask about other people's jobs. The CV page and the scorecard do
it like this.

### Tests

Nothing runs by itself in tests. `drainJobs()` from `tests/helpers.ts` runs
what is due, one job after the other, and answers what became of each;
`drainJobs(DateTime.now().plus({ minutes: 1 }))` brings a retry forward. With
`mail.fake()` emails are recorded as queued and never reach the table. To let
the queue send into the fake, call `mail.fake()` after adding and before
draining.

## Routes

Admins only, others get a 404.

| Method | Path                          | What                                                                          |
| ------ | ----------------------------- | ----------------------------------------------------------------------------- |
| GET    | `/admin/background`           | How much waits and runs, what has failed, and the last round of the scheduler |
| POST   | `/admin/background/retry`     | Try everything that failed again                                              |
| POST   | `/admin/background/:id/retry` | Try one again                                                                 |

The page names the kind of work and the error, not the person. Trying again is
in the audit log as `admin.background_retry`.

## Not moved

Asking the identity provider after a webhook (`app/services/identity/background.ts`)
still runs in memory. The scheduler finds what was lost, so nothing is missing.
The receipt for a new application is queued right after the application is
stored, not in its transaction; a crash in that moment loses it.
