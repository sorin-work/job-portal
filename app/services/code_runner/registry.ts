import app from '@adonisjs/core/services/app'
import env from '#start/env'
import type { CodeRunner } from '#services/code_runner/runner'
import FakeRunner from '#services/code_runner/fake'
import SandboxRunner from '#services/code_runner/sandbox'

const DEFAULT_SOCKET = '/run/code-runner/runner.sock'

/**
 * Every runner the app knows, by the name that goes into CODE_RUNNER. A new
 * one is its own file and one line here.
 */
const RUNNERS: Record<string, () => CodeRunner> = {
  sandbox: () => new SandboxRunner({ socket: env.get('CODE_RUNNER_SOCKET') || DEFAULT_SOCKET }),
  fake: () => new FakeRunner(),
}

/**
 * Builds the runner the environment asks for, or null without one. Throws
 * when the configuration cannot work; the routes call it at boot.
 */
export function runnerFromConfig(config: {
  name: string | undefined
  inProduction: boolean
}): CodeRunner | null {
  if (!config.name) return null
  if (!Object.hasOwn(RUNNERS, config.name)) {
    throw new Error(
      `CODE_RUNNER is "${config.name}"; known are ${Object.keys(RUNNERS).join(', ')}.`
    )
  }
  if (config.name === 'fake' && config.inProduction) {
    throw new Error(
      'CODE_RUNNER=fake makes results up instead of running code. It does not work in production.'
    )
  }
  return RUNNERS[config.name]()
}

let current: CodeRunner | null | undefined

/** The runner in use, or null: then coding exercises are hidden. */
export function codeRunner() {
  if (current === undefined) {
    current = runnerFromConfig({ name: env.get('CODE_RUNNER'), inProduction: app.inProduction })
  }
  return current
}

/** Uses another runner until the returned function is called. For tests. */
export function swapCodeRunner(runner: CodeRunner | null) {
  const before = current
  current = runner
  return () => {
    current = before
  }
}
