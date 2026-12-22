import type { CodeLanguage, Outcome } from '#domain/coding'

/**
 * The one place this app hands somebody else's code to. An implementation
 * talks to a service that keeps it away from everything: it never runs code
 * in this process, in this container or anywhere with a network.
 *
 * It gets the inputs of the tests and returns what was printed. It does not
 * get the expected outputs, so code that looks around cannot find them.
 */
export interface CodeRunner {
  /** What the environment calls it. */
  readonly name: string

  /** Whether a run would work right now. Quick, and never throws. */
  ready(): Promise<boolean>

  /**
   * Runs the code once for every input, and returns one outcome each, in the
   * same order. A program that crashes or takes too long is an outcome too.
   * Throws RunnerUnavailable for everything that is not the program's doing.
   */
  run(job: CodeJob): Promise<Outcome[]>
}

export type CodeJob = {
  language: CodeLanguage
  code: string
  inputs: string[]
  /** For each input on its own. */
  timeoutMs: number
}

/** The runner is down, busy or answers nonsense. The candidate must not pay for it. */
export class RunnerUnavailable extends Error {
  constructor(
    detail: string,
    /** Whether it had the code by then: some code may be what breaks it. */
    readonly reached: boolean
  ) {
    super(detail)
  }
}
