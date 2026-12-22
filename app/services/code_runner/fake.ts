import type { Outcome } from '#domain/coding'
import { RunnerUnavailable, type CodeJob, type CodeRunner } from '#services/code_runner/runner'

/**
 * For trying the pages on your own machine: it does not run anything. The
 * "program" prints its input again, unless the code has a comment that says
 * otherwise:
 *
 *   fake:print 355     prints that instead
 *   fake:error         stops with an error (also fake:timeout, fake:memory)
 *   fake:down          the runner does not answer
 */
export default class FakeRunner implements CodeRunner {
  readonly name = 'fake'

  async ready() {
    return true
  }

  async run({ code, inputs }: CodeJob): Promise<Outcome[]> {
    const [, word, rest] = /fake:(print|error|timeout|memory|down)(?: (.*))?/.exec(code) ?? []
    if (word === 'down') throw new RunnerUnavailable('fake:down', true)
    return inputs.map((input) => {
      if (word === 'print') return { status: 'ok', stdout: `${rest ?? ''}\n`, stderr: '', ms: 1 }
      if (word === 'error' || word === 'timeout' || word === 'memory') {
        return { status: word, stdout: '', stderr: 'A canned error, no code was run.\n', ms: 1 }
      }
      return { status: 'ok', stdout: input, stderr: '', ms: 1 }
    })
  }
}
