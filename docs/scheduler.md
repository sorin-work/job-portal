# The scheduler

`node ace scheduler:work` does what has to happen by the clock: it ends adverts, sends job alerts and
reminders, cleans up, and adds work for the [queue](background-jobs.md). It goes through a list of
tasks, waits 15 minutes (`--every <minutes>` to change it), and starts again.

The list is `TASKS` in `app/services/scheduler/tasks.ts`. Everything around it is in the same folder.

## One task at a time, everywhere

Any number of schedulers may run, for example one per machine. Before a task starts, it takes an
advisory lock of PostgreSQL with its name. A process that does not get the lock leaves the task out
and goes on with the next one; it does not wait.

Each lock has a connection of its own, outside of the pool, for as long as the task runs. That is one
connection more per scheduler than `config/database.ts` says. No transaction is open on it.

| What happens                         | What becomes of the lock                                                                            |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- |
| The task ends or throws              | Given back                                                                                          |
| The process dies                     | Gone at once, with the connection                                                                   |
| The machine or the network goes away | Gone after about 90 seconds without an answer (`tcp_keepalives_*`)                                  |
| The connection breaks in the middle  | Gone. The task is asked to stop, the log warns, and another process may start the same task         |
| The task hangs                       | Given up after 30 minutes, or what the task says (`minutes`). The next task runs                    |
| The process is frozen                | The server closes the connection a minute after that limit (`idle_session_timeout`, PostgreSQL 14+) |

So in rare cases two processes are at the same task. The lock saves work; what keeps an email from
leaving twice is that every task claims a record in the transaction that changes it. Keep doing that.

A task that hangs cannot be ended from outside. It is started again in the next round, and after three
runs that have not come back the process leaves it out and logs an error on every round. Restart it then.

PgBouncer has to be in session mode for the scheduler: in transaction mode it hands connections
around, and the locks with them.

## Adding a task

Write the work as a function in the service it belongs to and add an entry:

```ts
task({
  name: 'talks:remind', // names the lock and stands in the log
  run: () => remindOfTalks(),
  done: (count) => `${count} talks reminded of`, // only asked when run() answers something
}),
```

- Put it at the end, before `queue:watch`. When it goes on with what another task leaves, put it after
  that one and say so in a comment. Nothing may depend on it: the other task can have failed.
- `done` may answer a list, with `false` or 0 for what is not worth a line.
- `minutes` when it may take longer than half an hour.
- What it throws is logged with its name, and the next task runs. In a loop over records, catch the
  error of each: one bad record would otherwise keep all after it waiting, in every round.
- Do not load everything there is. Take a limited number per round, or go through it in batches like
  `sendDueAlerts`. With a limit, move what you have tried to the end of the line.
- `run` gets an `AbortSignal`. A loop over thousands of records looks at it between two of them
  (`signal.aborted`) and stops: the process is to end, the lock is lost, or the time is up.

## By hand

`jobs:expire`, `alerts:send` and `identity:refresh` run one task (the last one two) at once and take
the same lock. When another process has it, they say so and end with code 0, because the work is
being done. They end with code 1 when the task fails.

## Job alerts

`dueAlerts()` asks the database which alerts are due, 200 at a time by id. The rule is `isDue()` in
`app/domain/alerts.ts`: 23 hours after the last email, or seven days less an hour. These are hours,
not days of a calendar, so they do not depend on a time zone. A test compares the two.

An alert that fails stays due and is logged. The round goes on after it, and the next round tries it
again.

## What to watch

- `/admin/background` says when the last round ended and which tasks went wrong in it, and warns when
  none has ended for an hour (or for two rounds, if they are further apart). A monitoring program can
  ask the table `scheduler_rounds`, which has one row: `ended_at`, `every_minutes`, `failed`.
- In the log, every line about a task has its name in `task`:

| Message                                      | Level | What to do                                                            |
| -------------------------------------------- | ----- | --------------------------------------------------------------------- |
| `scheduler: round ended`                     | info  | Nothing. With `seconds`, `failed`, and how many were `busy` elsewhere |
| `scheduler: another process is at this task` | info  | Nothing                                                               |
| `scheduler: a slow task`                     | warn  | It took more than a minute, see `seconds`. Look if that grows         |
| `scheduler: a task failed`                   | error | Read the error. It is tried again in the next round                   |
| `scheduler: a task did not come back, ...`   | error | It hangs. See what it waits for                                       |
| `scheduler: a task was left out, ...`        | error | Restart the scheduler                                                 |
| `scheduler: lost the lock of a task, ...`    | warn  | Nothing, unless it happens often: connections to the database break   |
| `scheduler: the database does not answer`    | error | The round is broken off and starts again after a minute               |

`SELECT application_name, backend_start FROM pg_stat_activity WHERE application_name LIKE 'scheduler %'`
shows which task runs now and since when.

## Stopping

On SIGTERM no further task is started, and the process ends when the running one has finished. Job
alerts stop after the alert they are at. The compose file gives it two minutes. A process that is
killed loses nothing that the next round does not find.
