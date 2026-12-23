import { Alert } from '~/components/ui'

export type SchedulerProps = {
  /** "4 minutes ago", or null when there never was a round. */
  lastRound: string | null
  /** No round for so long that something is wrong. */
  quiet: boolean
  /** Names of the tasks that went wrong in the last round. */
  failed: string[]
}

/** One line about the periodic work, a warning when nobody does it. */
export default function SchedulerState({ lastRound, quiet, failed }: SchedulerProps) {
  return (
    <div className="mb-4 space-y-3">
      {quiet ? (
        <Alert kind="error">
          {lastRound
            ? `The scheduler finished its last round ${lastRound}.`
            : 'The scheduler has never finished a round.'}{' '}
          Without it adverts do not end, and no job alerts and reminders are sent. Start{' '}
          <code>node ace scheduler:work</code>, or the scheduler service of the compose file.
        </Alert>
      ) : (
        <p className="text-sm text-slate-600">Scheduler: last round {lastRound}.</p>
      )}
      {failed.length ? (
        <Alert kind="error">
          Went wrong in that round: {failed.join(', ')}. The log of the scheduler says why. They are
          tried again in every round.
        </Alert>
      ) : null}
    </div>
  )
}
