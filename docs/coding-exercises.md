# Coding exercises

An employer writes a small task for an advert and sends it to single
applicants. The applicant writes and runs code in the browser and hands it
in. The team reads the code, the results of the tests and every run before
that. Results are facts for people: no application moves by itself, and there
is no score.

It needs a code runner. Without one the links and buttons are hidden,
finished exercises stay readable, and somebody in the middle of one can still
write and hand in.

## Trying it

Without running anything, on your own machine:

```bash
CODE_RUNNER=fake npm run dev
```

The fake runner prints the input again. A comment in the code changes that:
`fake:print 355`, `fake:error`, `fake:timeout`, `fake:memory`, and `fake:down`
for a runner that does not answer. In production the app refuses to start
with it.

With the real runner, in the compose setup:

```bash
CODE_RUNNER=sandbox docker compose --profile code-runner up -d --build
```

Read [What the runner is trusted with](#what-the-runner-is-trusted-with)
first. In the demo data `candidate@example.com` has an open invitation for the
backend advert, and `demo@example.com` can read what Tom Okafor handed in.

To use it from `npm run dev` on Linux, put the socket where your account can
reach it. The folder must belong to group 1000, or change `--user`:

```bash
mkdir -p tmp/code-runner && chmod 770 tmp/code-runner
docker build -t job-portal-code-runner:local docker/code-runner
docker run -d --name code-runner --init --network none --read-only \
  --user "0:$(id -g)" \
  --cap-drop ALL --cap-add SETUID --cap-add SETGID \
  --security-opt no-new-privileges:true \
  --memory 512m --memory-swap 512m --cpus 1 --pids-limit 128 \
  --tmpfs /work:mode=0755,size=4m --tmpfs /dev/shm:mode=0700,size=1m \
  --sysctl kernel.shmmni=0 --sysctl kernel.msgmni=0 \
  --sysctl "kernel.sem=0 0 0 0" --sysctl fs.mqueue.queues_max=0 \
  -v "$PWD/tmp/code-runner:/run/code-runner" job-portal-code-runner:local
CODE_RUNNER=sandbox CODE_RUNNER_SOCKET=$PWD/tmp/code-runner/runner.sock npm run dev
```

Docker Desktop on macOS and Windows does not pass socket files to the host.
Use the compose setup or the fake runner there.

## What the runner is trusted with

It runs programs written by strangers. `docker/code-runner` is a small service
of our own for that, in a container that has:

- **no network at all**, not even one with the app in it. The app talks to it
  through a socket file in a volume that both see. No port is published.
- a read-only file system. A program can write nowhere, and the few ways to
  leave something in memory for the next program are switched off.
- **two capabilities, `SETUID` and `SETGID`**, to change to the account a
  program runs under. The server process is root inside the container, with
  nothing else that makes root powerful. It is not `--privileged`, it does not
  get the Docker socket, and no device or folder of the host.
- limits: 512 MB of memory, one CPU, 128 processes.

Every program gets an account that is used once, 5 seconds, 64 processes, and
an output of 64 KB. When it ends, everything under its account is killed. One
program runs at a time, up to ten requests wait.

The runner checks all of this when it starts, and exits with a list of what is
missing instead of running code in a container that is less strict.

### On a shared host

Programs share the kernel of the host, as in every ordinary container. A bug
in the kernel that lets a program out of a container lets it out of this one,
and then into whatever else runs there: the database with the applicants, the
other containers, other people's projects. So:

- On a host that matters, keep the kernel and Docker up to date, and do not
  switch the runner on if you do not need it.
- Better, run it where nothing else is. The app only needs the socket file, so
  "elsewhere" means a machine of its own with something that carries the
  socket, or a virtual machine with this whole setup in it. Rootless Docker or
  user namespaces (`userns-remap`) help as well; neither was tried here.
- A program can keep one CPU busy for as long as people send runs. The rate
  limit slows that down, it does not prevent it.

`docker/code-runner/check.mjs` sends programs that misbehave (network, files,
shared memory, privileges, forks, memory, output, processes left behind) and
says whether each was stopped. CI runs it on every change. Run it once on your
own host:

```bash
docker compose exec -T code-runner node --input-type=module - < docker/code-runner/check.mjs
```

### Why not Piston or Judge0

Looked at in December 2026, in their own documentation:

|               | [Piston](https://github.com/engineer-man/piston) | [Judge0](https://github.com/judge0/judge0)                        | Our own                       |
| ------------- | ------------------------------------------------ | ----------------------------------------------------------------- | ----------------------------- |
| Privileges    | `--privileged`                                   | `--privileged`, for server and workers                            | two capabilities              |
| What it needs | cgroup v2, languages downloaded after the start  | cgroup v1 (a kernel parameter), PostgreSQL and Redis              | nothing                       |
| Isolation     | isolate: namespaces, cgroups, own accounts       | isolate, the same                                                 | the container, own accounts   |
| Languages     | about 90                                         | more than 90                                                      | three                         |
| Licence       | MIT                                              | GPL-3.0                                                           | part of this repository (MIT) |
| State         | maintained, no numbered releases                 | last release April 2024, after three critical escapes to the host | ours to maintain              |

Both put a good sandbox into a container that has no walls: `--privileged`
means that whoever gets out of the sandbox is root on the host. That is a fair
trade on a machine used for nothing else, and a bad default for a compose file
that people start next to a database. We give up most languages and cgroups
per program for a container that Docker still holds.

The price is that this is our code to look after. It is one file without
dependencies. If you have a machine for it, an adapter for Piston is one file
behind `CodeRunner` in `app/services/code_runner/runner.ts` and one line in
`registry.ts`.

## The exercise

One per advert, at `/employer/jobs/:id/exercise`: the task in Markdown, 1 to
10 example tests, up to 10 hidden ones, the languages with starter code, and a
time limit from 10 to 180 minutes. A test is an input and the output it should
lead to: programs read standard input and print. White space at the end of
lines and of the output is ignored.

"Try it with your own solution" runs all tests with code of the team and
stores nothing. An exercise whose own author does not pass is found there.

A copy of an advert has a copy of its exercise. An attempt takes a copy when
it starts and keeps it, whatever is edited later.

## Hidden tests

The candidate is told that there are some. Nothing else about them leaves the
server: not how many, no input, no expected output, no result, no error
message.

- They are not run while the candidate works. "2 of 3 passed" after every run
  would let a program ask about an input, one bit at a time.
- They are run once, for what was handed in, after the answer to that request
  was sent, so its duration says nothing either.
- The runner gets inputs only. The app compares, so no program can find the
  expected output by looking around.
- Results are in a column of their own (`coding_runs.hidden_results`), and the
  candidate's page is put together field by field.

## The clock

The candidate can choose [more time](adjustments.md) before the start and take
breaks, in which the task is hidden. The company is not told, and sees days
instead of times.

The server keeps it. It starts with the consent and does not stop when the
page is closed. It stands still while code is running, because waiting in line
is not the candidate's fault; the editor is locked meanwhile.

**When the runner does not answer**, the clock stays where it is, the run does
not count, and the page says so without showing the task. The candidate goes
on when it works again, or decides to go on without running code, or comes
back within the time in which the exercise is open (24 hours plus the limit).
Nobody can start while the runner is down.

Handing in never needs the runner. The tests then wait and are run by the
scheduler as soon as it answers. Code that breaks the runner itself is given
up after five tries, and the team is told to read it.

The page saves the code every 20 seconds, with every run, and in the browser
(`localStorage`) all the time. When the time is up it hands in what is there;
the server takes that up to 60 seconds late. If nobody has the page open, the
last saved code counts.

## When things change around it

| What happens                                   | Exercise                                                                |
| ---------------------------------------------- | ----------------------------------------------------------------------- |
| Application withdrawn, rejected or hired       | Closed. Open again if the rejection is taken back                       |
| Advert closed or expired                       | Goes on: that stops new applications only                               |
| Company suspended, advert hidden by moderators | On hold, no new invitations. A running clock goes on                    |
| Exercise edited                                | One that has started keeps its copy; an invitation follows the change   |
| Exercise switched off                          | No invitations and no starts; one that has started goes on              |
| Invitation not taken up in 14 days             | Runs out; the team can send it again                                    |
| Time ran out, or nobody came back              | The team can let the candidate continue with their code and a new clock |
| Candidate would rather not                     | Over. The team gets an email and sees it as a fact                      |
| Account deleted                                | Deleted with the code and every run                                     |

"Let them continue" gives a new clock, for whatever reason the team has.

## The editor

A text box with line numbers, Tab and indentation (`code_editor.tsx`), about
150 lines and no library. CodeMirror 6 with its basic setup and two
languages is 188 KB compressed (measured in December 2026), mostly for colours. The text box works with screen readers, phones
and the browser's own undo, and needs nothing from the content security
policy. It is loaded only on the pages that have it.

Output of a program is plain text for React, never HTML. Control characters
and colour codes are taken out, and 4,000 characters of output and 2,000 of
errors are kept per test.

## Routes

| Route                                      | Who       | What                                                   |
| ------------------------------------------ | --------- | ------------------------------------------------------ |
| `GET /exercises/:id`                       | candidate | The explanation, the editor or what was handed in      |
| `POST /exercises/:id/start`                | candidate | `consent: true` and `terms`                            |
| `POST /exercises/:id/run`                  | candidate | `language`, `code`. JSON: `{ok}`, 409, 422, 429 or 503 |
| `POST /exercises/:id/save`                 | candidate | `language`, `code`. JSON: `{saved}`                    |
| `POST /exercises/:id/resume`               | candidate | Goes on; `without: true` although the runner is down   |
| `POST /exercises/:id/hand-in`              | candidate | `language`, `code`                                     |
| `POST /exercises/:id/decline`              | candidate | Would rather not                                       |
| `GET, PUT /employer/jobs/:id/exercise`     | employer  | The exercise                                           |
| `GET /employer/jobs/:id/exercise/trial`    | employer  | The page for a trial                                   |
| `POST /employer/jobs/:id/exercise/trial`   | employer  | `language`, `code`. JSON: `{visible, hidden}`          |
| `GET /employer/applications/:id/exercise`  | employer  | What was handed in; `?run=` opens the code of one run  |
| `POST /employer/applications/:id/exercise` | employer  | Sends the exercise, or lets them continue              |

Limits (`start/limits/coding_exercises.ts`): 30 runs in 5 minutes per account,
trials included; 120 saves in 10 minutes; 100 runs per attempt. Handing in has
no limit.

## Tables

- `coding_exercises`: `job_id` (unique), `enabled`, `text`, `languages`,
  `starters`, `visible_tests`, `hidden_tests`, `minutes`. Tests are lists of
  `{name, input, expected}`.
- `coding_attempts`: `application_id` (unique), `invited_by_id`, `status`
  (`invited`, `active`, `finished`, `declined`), `end_reason` (`handed_in`,
  `time`, `abandoned`), `exercise` (the copy), `expires_at`, `consented_at`,
  `terms_version`, `started_at`, `finished_at`, `declined_at`, `seconds_used`,
  `clock_started_at` (null while it stands still), `runs_used`, `language`,
  `code` (the last that arrived).
- `coding_runs`: `attempt_id`, `kind` (`run`, `final`), `status` (`waiting`,
  `running`, `done`, `unavailable`, `failed`), `language`, `code`,
  `visible_results`, `hidden_results` (finals only), `tries`, `started_at`.

## Variables

| Variable             | What                                                       |
| -------------------- | ---------------------------------------------------------- |
| `CODE_RUNNER`        | `sandbox`, `fake` (not in production), or empty for none   |
| `CODE_RUNNER_SOCKET` | The socket file, `/run/code-runner/runner.sock` unless set |

## Another language

Three places: the program in `docker/code-runner/Dockerfile`, how to call it in
`LANGUAGES` in `server.mjs`, and `CODE_LANGUAGES` with starter code in
`app/domain/coding.ts` (the compiler finds the rest). A language that compiles
needs a place to write, which programs do not have today.
