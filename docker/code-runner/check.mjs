/*
|--------------------------------------------------------------------------
| Does the runner hold?
|--------------------------------------------------------------------------
|
| Sends programs that misbehave to a running code runner and checks that
| each of them is stopped and the next one still works:
|
|   docker compose --profile code-runner up -d code-runner
|   docker compose exec -T code-runner node --input-type=module - < docker/code-runner/check.mjs
|
| CI does this for every change. It finds a limit that is missing; it is no
| proof that nobody can get out.
|
*/

import assert from 'node:assert/strict'
import { request } from 'node:http'

const socketPath = process.env.CODE_RUNNER_SOCKET ?? '/run/code-runner/runner.sock'

function post(body) {
  return new Promise((resolve, reject) => {
    const call = request({ socketPath, path: '/run', method: 'POST' }, async (response) => {
      let text = ''
      for await (const chunk of response) text += chunk
      resolve({ status: response.statusCode, body: JSON.parse(text) })
    })
    call.on('error', reject)
    call.end(JSON.stringify(body))
  })
}

async function run(language, code, inputs = [''], timeoutMs = 3000) {
  const { status, body } = await post({ language, code, inputs, timeoutMs })
  assert.equal(status, 200, JSON.stringify(body))
  return body.results
}
const python = async (code, input = '', timeoutMs) =>
  (await run('python', code, [input], timeoutMs))[0]

const probes = {
  'every language reads its input and prints': async () => {
    const js = 'console.log(require("fs").readFileSync(0, "utf8").trim().toUpperCase())'
    const ts = `import { readFileSync } from 'node:fs'\nconst text: string = readFileSync(0, 'utf8')\nconsole.log(text.trim().toUpperCase())`
    for (const [language, code] of [
      ['javascript', js],
      ['typescript', ts],
      ['python', 'print(input().upper())'],
    ]) {
      const results = await run(language, code, ['straße', 'two'])
      assert.deepEqual(
        results.map(({ status, stdout, stderr }) => [status, stdout.trim(), stderr]),
        [
          ['ok', 'STRASSE', ''],
          ['ok', 'TWO', ''],
        ],
        language
      )
    }
  },
  'no network, not even the runner itself': async () => {
    const result = await python(`
import socket, os
def attempt(name, work):
    try:
        work()
        print(name, 'WORKED')
    except Exception as error:
        print(name, 'refused')
attempt('internet', lambda: socket.create_connection(('1.1.1.1', 53), 1))
attempt('names', lambda: socket.gethostbyname('example.com'))
def runner():
    s = socket.socket(socket.AF_UNIX)
    s.connect('/run/code-runner/runner.sock')
attempt('runner', runner)
print(sorted(os.listdir('/sys/class/net')))
`)
    assert.equal(result.stdout, "internet refused\nnames refused\nrunner refused\n['lo']\n")
  },
  'nowhere to write, and nothing of others to read': async () => {
    const result = await python(`
import os
found = []
for top in ['/', '/dev', '/proc/sys']:
    for folder, _, files in os.walk(top):
        if top == '/' and folder.startswith(('/proc', '/sys', '/dev')):
            continue
        # Everybody may write there, and the limit of zero queues still refuses.
        if os.access(folder, os.W_OK) and folder != '/dev/mqueue':
            found.append(folder)
for place in ['.', '/tmp', '/dev/shm', '/work', '/run/code-runner', '/dev/mqueue']:
    try:
        open(place + '/left', 'w').write('x')
        found.append('left in ' + place)
    except OSError:
        pass
print(found)
print(len(os.listdir('/work')))
`)
    assert.equal(result.stdout, '[]\n1\n', result.stderr)
  },
  'no messages between programs': async () => {
    const result = await python(`
import ctypes, os
libc = ctypes.CDLL(None, use_errno=True)
print(libc.shmget(4711, 4096, 0o1666), libc.msgget(4711, 0o1666), libc.semget(4711, 1, 0o1666))
print(ctypes.CDLL('librt.so.1').mq_open(b'/left', os.O_CREAT | os.O_RDWR, 0o666, None))
`)
    assert.equal(result.stdout, '-1 -1 -1\n-1\n', result.stderr)
  },
  'no powers, and none to be had': async () => {
    const result = await python(`
import ctypes, os
status = open('/proc/self/status').read()
print([line.split()[1] for line in status.splitlines() if line.startswith(('CapPrm', 'CapEff', 'CapAmb'))])
print(os.getuid() >= 20000, os.getgroups())
libc = ctypes.CDLL(None)
print(libc.unshare(0x10000000), libc.unshare(0x40000000))
for call in (lambda: os.setuid(0), lambda: os.kill(1, 9), lambda: os.kill(os.getppid(), 9)):
    try:
        call()
        print('WORKED')
    except PermissionError:
        print('refused')
for pid in filter(str.isdigit, os.listdir('/proc')):
    try:
        if os.stat('/proc/' + pid).st_uid != os.getuid():
            open('/proc/' + pid + '/environ').read()
            print('read the environment of', pid)
    except OSError:
        pass
`)
    assert.equal(
      result.stdout,
      `['${'0'.repeat(16)}', '${'0'.repeat(16)}', '${'0'.repeat(16)}']\nTrue []\n-1 -1\nrefused\nrefused\nrefused\n`,
      result.stderr
    )
  },
  'a loop without an end': async () => {
    const result = await python('while True: pass', '', 1000)
    assert.equal(result.status, 'timeout')
    assert.ok(result.ms < 3000)
  },
  'more memory than there is': async () => {
    const result = await python('x = []\nwhile True: x.append(bytearray(10_000_000))', '', 8000)
    assert.equal(result.status, 'memory')
  },
  'more output than anyone reads': async () => {
    const result = await python('while True: print("y" * 1000)')
    assert.equal(result.status, 'output')
    assert.ok(result.stdout.length <= 64 * 1024)
    const loud = await python('import sys\nfor i in range(9999): sys.stderr.write("e" * 100)')
    assert.equal(loud.status, 'ok')
    assert.ok(loud.stderr.length <= 8 * 1024)
  },
  'a program that multiplies': async () => {
    const result = await python(
      'import os\nwhile True:\n  try: os.fork()\n  except OSError: pass',
      '',
      1500
    )
    assert.equal(result.status, 'timeout')
  },
  'a program that stays behind': async () => {
    const result = await python(
      `import os, time\nif os.fork() == 0:\n  os.setsid()\n  time.sleep(60)\nprint('done')`
    )
    assert.deepEqual([result.status, result.stdout], ['ok', 'done\n'])
    assert.ok(result.ms < 2500)
    const after = await python(
      `import os\nprint([p for p in os.listdir('/proc') if p.isdigit() and os.stat('/proc/' + p).st_uid >= 20000 and int(p) != os.getpid()])`
    )
    assert.equal(after.stdout, '[]\n')
  },
  'a mistake is told apart, and the input is not in the arguments': async () => {
    const failed = await python('raise ValueError("no")')
    assert.equal(failed.status, 'error')
    assert.match(failed.stderr, /ValueError: no/)
    const seen = await python(
      `import glob\nprint(any('needle' in open(f).read() for f in glob.glob('/proc/[0-9]*/cmdline')))`,
      'needle'
    )
    assert.equal(seen.stdout, 'False\n')
  },
  'nonsense is refused': async () => {
    for (const body of [
      null,
      { language: 'constructor', code: '', inputs: [''], timeoutMs: 1000 },
      { language: 'python', code: 'print(1)', inputs: [], timeoutMs: 1000 },
      { language: 'python', code: 'print(1)', inputs: [''], timeoutMs: 1e9 },
    ]) {
      assert.equal((await post(body)).status, 400)
    }
  },
  'the ones in line get their turn': async () => {
    const all = await Promise.all(Array.from({ length: 5 }, (_, i) => python(`print(${i} * 2)`)))
    assert.deepEqual(
      all.map((result) => result.stdout),
      ['0\n', '2\n', '4\n', '6\n', '8\n']
    )
  },
}

let failed = 0
for (const [name, probe] of Object.entries(probes)) {
  try {
    await probe()
    console.log(`ok      ${name}`)
  } catch (error) {
    failed += 1
    console.log(`FAILED  ${name}\n${error.message}`)
  }
}
process.exit(failed ? 1 : 0)
