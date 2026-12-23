import { router, usePoll } from '@inertiajs/react'
import { useState } from 'react'
import { Alert, Button, Card } from '~/components/ui'
import { moneyText } from '@domain/llm_usage'
import type { SpaceView, VectorsOverview } from '@domain/meaning'

const number = (value: number) => value.toLocaleString('en')

/** Asks again while something is computed. */
function Refresh() {
  usePoll(4000, { only: ['vectors'] })
  return null
}

function Space({ space, title }: { space: SpaceView; title: string }) {
  const { counts } = space
  return (
    <div className="space-y-1">
      <h3 className="font-medium">{title}</h3>
      <p className="break-words">
        {space.model}, {space.connectionName}
        {space.dimensions ? `, ${number(space.dimensions)} numbers each` : ''}
      </p>
      <p>
        {number(counts.ready)} of {number(counts.adverts + counts.profiles)} vectors are there (
        {number(counts.adverts)} adverts, {number(counts.profiles)} profiles)
        {counts.waiting ? `, ${number(counts.waiting)} wait` : ''}
        {counts.refused ? `, ${number(counts.refused)} texts were refused by the model` : ''}.
      </p>
      {space.problem ? <p className="text-red-700">Last problem: {space.problem}</p> : null}
      {!space.reachable ? (
        <p className="text-amber-800">
          Its connection was changed, switched off or removed, so nothing new is computed with it.
        </p>
      ) : null}
    </div>
  )
}

/** The vectors behind "Matching by meaning": what there is, what it costs, start and stop. */
export default function AdminVectors({ vectors }: { vectors: VectorsOverview }) {
  const [busy, setBusy] = useState(false)
  const { extension, chosen, active, building, estimate } = vectors
  const options = {
    preserveScroll: true,
    onStart: () => setBusy(true),
    onFinish: () => setBusy(false),
  }
  const start = () => router.post('/admin/llm/vectors', {}, options)
  const working = !!building || !!active?.counts.waiting
  const stuck = [building, active].some((space) => space?.problem || space?.counts.refused)

  return (
    <Card className="space-y-4 text-sm text-slate-700">
      {working ? <Refresh /> : null}
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-slate-900">Matching by meaning</h2>
        <p>
          Open adverts, and the profiles of candidates who agree to it, are turned into vectors by a
          model for embeddings. Lists then also contain what says the same in other words. Scores do
          not change.
        </p>
      </div>

      {extension === 'missing' ? (
        <Alert kind="info">
          Off: the PostgreSQL server of this site has no pgvector extension.
          docs/semantic-matching.md says how to add it without touching your data. Everything else
          works without it.
        </Alert>
      ) : !chosen && !active && !building ? (
        <p>
          Off: no model is chosen. Pick one for "Matching by meaning" under "What does what". It has
          to be a model for embeddings behind an OpenAI-compatible address. Anthropic offers none,
          so its connections are not in that list.
        </p>
      ) : (
        <>
          {extension === 'not_created' ? (
            <p>
              pgvector is installed on the server, but not switched on in this database. Starting
              does that, if the database account of this app may.
            </p>
          ) : null}
          {active ? <Space space={active} title="In use" /> : null}
          {building ? (
            <Space
              space={building}
              title={active ? 'Being computed, takes over when complete' : 'Being computed'}
            />
          ) : null}
          {chosen && estimate ? (
            <div className="space-y-1">
              <h3 className="font-medium">
                {active || building ? `Change to ${chosen.model}` : 'First run'}
              </h3>
              <p className="break-words">
                Sends {number(estimate.adverts)} open adverts and {number(estimate.profiles)}{' '}
                profiles to {chosen.name} ({chosen.model}), about {number(estimate.tokens)} tokens.
                Cost:{' '}
                {estimate.cost === null
                  ? 'unknown, the connection has no price'
                  : `about ${moneyText(estimate.cost)}`}
                . Later only what changes is sent.
              </p>
              {active ? (
                <p>
                  Vectors of two models cannot be compared, so all are computed again. The ones in
                  use stay until the new ones are complete.
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      <div className="flex flex-wrap gap-3">
        {chosen && extension !== 'missing' && (estimate || stuck) ? (
          <Button type="button" disabled={busy} onClick={start}>
            {estimate ? 'Compute the vectors' : 'Try again now'}
          </Button>
        ) : null}
        {building ? (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => router.delete('/admin/llm/vectors/building', options)}
          >
            Stop computing
          </Button>
        ) : null}
        {active ? (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              if (confirm('Delete all vectors? To have them again, all texts are sent again.')) {
                router.delete('/admin/llm/vectors', options)
              }
            }}
          >
            Delete all vectors
          </Button>
        ) : null}
      </div>
    </Card>
  )
}
