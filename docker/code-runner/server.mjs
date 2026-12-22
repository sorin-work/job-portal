/*
|--------------------------------------------------------------------------
| The code runner
|--------------------------------------------------------------------------
|
| Runs programs written by people nobody knows, one at a time, and says what
| they printed. It decides nothing: whether an output is right is the app's
| business, so an expected output never comes near the code.
|
| What holds a program back is the container around this file: no network, a
| read-only file system, almost no capabilities, limits on memory, CPU and
| processes. This file adds an account per program that is used for nothing
| else, a time limit, a limit on output, and it kills what is left behind.
| It does not start when the container is less strict than that.
|
| No dependencies on purpose. See docs/coding-exercises.md.
|
*/

import { spawn } from 'node:child_process'
import { accessSync, constants, readFileSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'

const SOCKET = '/run/code-runner/runner.sock'
const WORK = '/work'

/** A new language: the program in the Dockerfile, a line here, one in app/domain/coding.ts. */
const NODE = ['/usr/local/bin/node', '--no-warnings', '--max-old-space-size=256']
const LANGUAGES = {
  javascript: { file: 'main.js', command: [...NODE, 'main.js'] },
  typescript: { file: 'main.ts', command: [...NODE, 'main.ts'] },
  python: { file: 'main.py', command: ['/usr/bin/python3', '-I', '-B', 'main.py'] },
}

const MAX_BODY = 1024 * 1024
const MAX_INPUTS = 40
const MAX_STDOUT = 64 * 1024
const MAX_STDERR = 8 * 1024
/** For one program and for all of a request together. */
const MAX_TEST_MS = 10_000
const MAX_REQUEST_MS = 60_000
const MAX_WAITING = 10
const MAX_WAIT_MS = 30_000

/** Accounts that exist nowhere else. */
const FIRST_UID = 20_000
const UIDS = 10_000

/* -------------------------------------------------- is the container strict */

const read = (path) => readFileSync(path, 'utf8').trim()

/** Everything a program could use to reach out or to leave something behind. */
function findHoles() {
  const holes = []
  const check = (what, holds) => {
    let fine = false
    try {
      fine = holds()
    } catch {}
    if (!fine) holes.push(what)
  }
  const status = read('/proc/self/status')
  const field = (name) => new RegExp(`^${name}:\\s*(\\S+)`, 'm').exec(status)?.[1]
  const setuidAndSetgid = 0b1100_0000n

  check('it has a network (network_mode: none)', () =>
    Object.keys(networkInterfaces()).every((name) => name === 'lo')
  )
  check('the file system can be written to (read_only: true)', () => {
    try {
      accessSync('/', constants.W_OK)
      return false
    } catch (error) {
      return error.code === 'EROFS'
    }
  })
  check('it has more capabilities than SETUID and SETGID (cap_drop, cap_add)', () =>
    ['CapEff', 'CapPrm', 'CapBnd'].every((name) => BigInt(`0x${field(name)}`) === setuidAndSetgid)
  )
  check('programs can gain privileges (no-new-privileges)', () => field('NoNewPrivs') === '1')
  check('there is no seccomp profile', () => field('Seccomp') === '2')
  check('there is no memory limit (mem_limit)', () => read('/sys/fs/cgroup/memory.max') !== 'max')
  check(
    'there is no limit on processes (pids_limit)',
    () => read('/sys/fs/cgroup/pids.max') !== 'max'
  )
  check('there is no init process (init: true)', () => process.pid !== 1)
  check(
    'programs can write to /dev/shm (tmpfs with mode=0700)',
    () => (statSync('/dev/shm').mode & 0o077) === 0
  )
  check(
    'programs can leave messages for each other (sysctls)',
    () =>
      read('/proc/sys/kernel/shmmni') === '0' &&
      read('/proc/sys/kernel/msgmni') === '0' &&
      read('/proc/sys/kernel/sem').split(/\s+/)[3] === '0' &&
      read('/proc/sys/fs/mqueue/queues_max') === '0'
  )
  return holes
}

/* ---------------------------------------------------------- one program */

let jobs = 0

function oomKills() {
  return Number(/^oom_kill (\d+)/m.exec(read('/sys/fs/cgroup/memory.events'))?.[1] ?? 0)
}

function processesOf(uid) {
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .filter((pid) => {
      try {
        const status = read(`/proc/${pid}/status`)
        return new RegExp(`^Uid:\\s*${uid}\\b`, 'm').test(status) && !/^State:\s*Z/m.test(status)
      } catch {
        return false
      }
    })
}

/**
 * Kills everything that runs under this account. It is done from inside the
 * account, so this server needs no capability for it and cannot hit itself.
 */
async function sweep(uid) {
  for (let round = 0; round < 50; round++) {
    if (processesOf(uid).length === 0) return
    await new Promise((resolve) => {
      const killer = spawn('/bin/sh', ['-c', 'kill -9 -1'], { uid, gid: uid, stdio: 'ignore' })
      killer.on('error', resolve)
      killer.on('close', resolve)
    })
    await sleep(10)
  }
  // Better no runner than one with a stranger in it: Docker starts a new one.
  console.error(`processes of ${uid} survived, stopping`)
  process.exit(1)
}

function collector(max, onFull) {
  const chunks = []
  let size = 0
  return {
    add(chunk) {
      if (size < max) chunks.push(chunk.subarray(0, max - size))
      size += chunk.length
      if (size > max) onFull?.()
    },
    text: () => Buffer.concat(chunks).toString('utf8'),
  }
}

async function runOnce({ uid, dir, command, input, timeoutMs, signal }) {
  const killsBefore = oomKills()
  const started = performance.now()
  let why = null
  const stop = (reason) => {
    why ??= reason
    void sweep(uid)
  }

  const child = spawn(
    '/bin/sh',
    [
      '-c',
      // When memory runs out, the kernel takes the program and not the server.
      'echo 1000 > /proc/self/oom_score_adj; exec "$@"',
      'job',
      '/usr/bin/prlimit',
      '--nproc=64',
      '--nofile=64',
      '--fsize=0',
      '--core=0',
      '--msgqueue=0',
      '--memlock=0',
      `--cpu=${Math.ceil(timeoutMs / 1000) + 1}`,
      '--',
      '/usr/bin/nice',
      ...command,
    ],
    {
      cwd: dir,
      uid,
      gid: uid,
      env: { PATH: '/usr/local/bin:/usr/bin:/bin', LANG: 'C.UTF-8', HOME: '/nonexistent' },
      stdio: 'pipe',
    }
  )
  const stdout = collector(MAX_STDOUT, () => stop('output'))
  const stderr = collector(MAX_STDERR)
  child.stdout.on('data', stdout.add)
  child.stderr.on('data', stderr.add)
  // A program that does not read its input is no reason to stop.
  child.stdin.on('error', () => {})
  child.stdin.end(input)

  const timer = setTimeout(() => stop('timeout'), timeoutMs)
  const abort = () => stop('aborted')
  signal.addEventListener('abort', abort)
  let ms = null
  const code = await new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('exit', () => {
      ms = Math.round(performance.now() - started)
      // What it started and left running still holds its output open.
      void sweep(uid)
    })
    child.on('close', resolve)
  }).finally(() => {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  })
  await sweep(uid)

  const status = why ?? (oomKills() > killsBefore ? 'memory' : code === 0 ? 'ok' : 'error')
  return { status, stdout: stdout.text(), stderr: stderr.text(), exitCode: code, ms }
}

/** Runs the code once per input, each time under a new account. */
async function runJob({ language, code, inputs, timeoutMs }, signal) {
  const { file, command } = LANGUAGES[language]
  const dir = `${WORK}/${++jobs}`
  const until = performance.now() + MAX_REQUEST_MS
  const results = []
  try {
    // It belongs to root: a program can read itself and write nowhere.
    await mkdir(dir, { mode: 0o755 })
    await writeFile(`${dir}/${file}`, code, { mode: 0o644 })
    for (const input of inputs) {
      const left = until - performance.now()
      if (signal.aborted) break
      if (left < 200) {
        results.push({ status: 'skipped', stdout: '', stderr: '', exitCode: null, ms: 0 })
        continue
      }
      const uid = FIRST_UID + (nextUid++ % UIDS)
      results.push(
        await runOnce({ uid, dir, command, input, timeoutMs: Math.min(timeoutMs, left), signal })
      )
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  return results
}
let nextUid = 0

/* ------------------------------------------------------------- the queue */

let busy = false
const waiting = []

/** One at a time, so that no program can take memory or time from another. */
async function takeTurn(signal) {
  if (!busy) {
    busy = true
    return true
  }
  if (waiting.length >= MAX_WAITING) return false
  return new Promise((resolve) => {
    const leave = () => {
      const place = waiting.indexOf(entry)
      if (place >= 0) waiting.splice(place, 1)
      done(false)
    }
    const timer = setTimeout(leave, MAX_WAIT_MS)
    const done = (value) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', leave)
      resolve(value)
    }
    const entry = () => done(true)
    signal.addEventListener('abort', leave)
    waiting.push(entry)
  })
}

function passTurn() {
  const next = waiting.shift()
  if (next) next()
  else busy = false
}

/* -------------------------------------------------------------- requests */

async function readJson(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY) return null
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return null
  }
}

function isJob(body) {
  return (
    body !== null &&
    typeof body === 'object' &&
    Object.hasOwn(LANGUAGES, body.language) &&
    typeof body.code === 'string' &&
    Array.isArray(body.inputs) &&
    body.inputs.length > 0 &&
    body.inputs.length <= MAX_INPUTS &&
    body.inputs.every((input) => typeof input === 'string') &&
    Number.isInteger(body.timeoutMs) &&
    body.timeoutMs >= 100 &&
    body.timeoutMs <= MAX_TEST_MS
  )
}

const server = createServer(async (request, response) => {
  const answer = (status, body) => {
    response.writeHead(status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(body))
  }
  if (request.method === 'GET' && request.url === '/health') {
    return answer(200, { languages: Object.keys(LANGUAGES) })
  }
  if (request.method !== 'POST' || request.url !== '/run') return answer(404, { error: 'unknown' })

  // Nobody waits for the answer any more, so the program can stop.
  const gone = new AbortController()
  response.on('close', () => gone.abort())

  const body = await readJson(request).catch(() => null)
  if (!isJob(body)) return answer(400, { error: 'invalid' })
  if (!(await takeTurn(gone.signal))) return answer(503, { error: 'busy' })
  try {
    const results = await runJob(body, gone.signal)
    if (!gone.signal.aborted) answer(200, { results })
  } catch (error) {
    // Never the code or the input: other people's work does not belong in a log.
    console.error(`a run failed: ${error.message}`)
    if (!response.headersSent) answer(500, { error: 'failed' })
  } finally {
    passTurn()
  }
})

const holes = findHoles()
if (holes.length > 0) {
  console.error(`Not starting. This container is not strict enough:\n- ${holes.join('\n- ')}`)
  console.error('Start it the way docker-compose.yml does, see docs/coding-exercises.md.')
  process.exit(1)
}

try {
  unlinkSync(SOCKET)
} catch {}
server.listen(SOCKET, async () => {
  await chmod(SOCKET, 0o660)
  console.log(`ready: ${Object.keys(LANGUAGES).join(', ')}`)
})
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => process.exit(0))
