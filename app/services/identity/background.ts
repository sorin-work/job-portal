import app from '@adonisjs/core/services/app'
import logger from '@adonisjs/core/services/logger'

const running = new Set<Promise<void>>()

/**
 * Work that should not keep a request waiting, such as asking the provider
 * something after its webhook got its answer. Losing it is allowed: the
 * scheduler finds what is left over. A normal shutdown waits for it.
 */
export function inBackground(what: string, work: () => Promise<unknown>) {
  const promise: Promise<void> = work()
    .then(() => {})
    .catch((error) => logger.error({ err: error }, `background work: could not ${what}`))
    .finally(() => running.delete(promise))
  running.add(promise)
}

export async function backgroundWorkDone() {
  await Promise.all(running)
}

app.terminating(backgroundWorkDone)
