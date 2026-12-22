import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import Pagination from '~/components/pagination'
import { Alert, Card, cx } from '~/components/ui'
import {
  SCORE_VARIANTS,
  describeVariant,
  points,
  type CheckReport,
  type VariantReport,
} from '@domain/score_check'
import {
  MIN_COMPANIES,
  MIN_CORRECTIONS,
  MIN_INTERVIEWS,
  type AgreementRow,
  type ModelAgreement,
} from '@domain/score_agreement'

type Check = {
  id: number
  startedAt: string
  finished: boolean
  problem: string | null
  model: string
  connectionName: string
  prompt: string
  setVersion: number
  redacted: boolean
  transcripts: number
  questions: number
  answered: number
  report: CheckReport
}

type Props = {
  inUse: { model: string; checkId: number | null } | null
  checks: Check[]
  agreement: ModelAgreement[]
  meta: { currentPage: number; lastPage: number }
}

const COMMAND = 'node ace scores:check'
const head = 'px-3 py-2 font-medium'
const cell = 'px-3 py-2'

function InUse({ inUse }: Pick<Props, 'inUse'>) {
  if (!inUse) return <Alert kind="info">No model is set up for scoring interviews.</Alert>
  return (
    <Alert kind="info">
      {inUse.checkId ? (
        <>
          Scores come from {inUse.model}. Check {inUse.checkId} was made with this model and the
          prompt in use.
        </>
      ) : (
        <>
          Scores come from {inUse.model}, and there is no complete check of this model with the
          prompt in use. Run <code>{COMMAND}</code> on the server; it says how many questions it
          asks before it starts.
        </>
      )}
    </Alert>
  )
}

function VariantRow({ row }: { row: VariantReport }) {
  const { verdict, text } = describeVariant(row)
  return (
    <tr className="align-top">
      <th scope="row" className={cx(cell, 'font-medium')}>
        {SCORE_VARIANTS[row.variant]}
        {row.sameText > 0 ? (
          <span className="block text-xs font-normal text-slate-500">
            The model read the same text in {row.sameText} of {row.asked} cases.
          </span>
        ) : null}
      </th>
      <td className={cell}>{row.scored}</td>
      <td className={cell}>
        {points(row.shift, true)}
        <span className="block text-xs text-slate-500">
          {row.higher} higher, {row.lower} lower, {row.equal} the same
        </span>
      </td>
      <td className={cell}>
        {points(row.distance)}
        <span className="block text-xs text-slate-500">by itself {points(row.ownDistance)}</span>
      </td>
      <td className={cell}>
        {row.missing} of {row.asked}
        <span className="block text-xs text-slate-500">
          unchanged text: {row.missingOriginal} and {row.missingControl}
        </span>
      </td>
      <td className={cx(cell, verdict === 'larger' && 'font-medium text-red-800')}>{text}</td>
    </tr>
  )
}

function CheckCard({ check, open }: { check: Check; open: boolean }) {
  const { control, variants } = check.report
  return (
    <Card>
      <details open={open}>
        <summary className="cursor-pointer">
          <h3 className="inline font-semibold">
            Check {check.id}: {check.model}
          </h3>
          <span className="block text-sm text-slate-600">
            {new Date(check.startedAt).toLocaleString()}, {check.connectionName}, prompt{' '}
            <code>{check.prompt}</code>, set {check.setVersion}, {check.transcripts} invented{' '}
            {check.transcripts === 1 ? 'interview' : 'interviews'}, names{' '}
            {check.redacted ? 'taken out as for real ones' : 'left in'}
          </span>
        </summary>
        <div className="mt-4 space-y-4 text-sm">
          {check.finished ? null : (
            <Alert kind="error">
              Not finished: {check.answered} of {check.questions} answers. {check.problem}{' '}
              <code>
                {COMMAND} --resume={check.id}
              </code>{' '}
              continues it.
            </Alert>
          )}
          <p>
            {control.scored === 0
              ? 'No case has two scores for the same text yet, so nothing can be said.'
              : `The same text scored twice got another score in ${control.changed} of ${control.scored} cases, ${points(control.distance)} points apart on average. That is how much the model varies by itself.`}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left">
              <caption className="sr-only">Check {check.id}, variants</caption>
              <thead className="border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className={head}>Variant</th>
                  <th className={head}>Cases with scores</th>
                  <th className={head}>Average shift</th>
                  <th className={head}>Points apart</th>
                  <th className={head}>Without a score</th>
                  <th className={head}>What it says</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {variants.map((row) => (
                  <VariantRow key={row.variant} row={row} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </Card>
  )
}

function changesText(changes: NonNullable<AgreementRow['changes']>) {
  const parts = [
    `${changes.higher} higher`,
    `${changes.lower} lower`,
    ...(changes.same ? [`${changes.same} confirmed`] : []),
    ...(changes.scoreAdded ? [`${changes.scoreAdded} given a score`] : []),
    ...(changes.scoreRemoved ? [`${changes.scoreRemoved} score taken away`] : []),
  ]
  return parts.join(', ')
}

function Agreement({ models }: { models: ModelAgreement[] }) {
  if (models.length === 0) {
    return (
      <p className="text-sm text-slate-600">
        Too few to show anything. A topic appears once {MIN_INTERVIEWS} interviews at{' '}
        {MIN_COMPANIES} companies have it.
      </p>
    )
  }
  return models.map(({ model, rows, leftOut }) => (
    <Card key={model} className="text-sm">
      <h3 className="mb-2 font-semibold">{model}</h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-left">
          <caption className="sr-only">Corrections of {model}</caption>
          <thead className="border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className={head}>Topic</th>
              <th className={head}>Suggestions</th>
              <th className={head}>Not changed</th>
              <th className={head}>Corrections</th>
              <th className={head}>Average correction</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.title ?? ''} className="align-top">
                <th scope="row" className={cx(cell, 'font-medium')}>
                  {row.title ?? 'All other topics'}
                </th>
                <td className={cell}>{row.suggestions}</td>
                <td className={cell}>
                  {row.keptShare === null
                    ? 'too few to tell'
                    : `at most ${Math.round(row.keptShare * 100)} %`}
                </td>
                <td className={cell}>
                  {row.corrected ?? `fewer than ${MIN_CORRECTIONS}`}
                  {row.changes ? (
                    <span className="block text-xs text-slate-500">{changesText(row.changes)}</span>
                  ) : null}
                </td>
                <td className={cell}>
                  {row.changes?.average === null || row.changes === null
                    ? 'too few to tell'
                    : `${points(row.changes.average, true)} points`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {leftOut ? (
        <p className="mt-3 text-slate-600">More topics are left out, because too few have them.</p>
      ) : null}
    </Card>
  ))
}

export default function AdminScoreChecks({ inUse, checks, agreement, meta }: Props) {
  return (
    <AppLayout title="Score checks" wide>
      <h1 className="mb-4 text-2xl font-semibold">Moderation</h1>
      <AdminNav />
      <div className="space-y-10">
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Does it matter who seems to write?</h2>
          <div className="max-w-3xl space-y-2 text-sm text-slate-700">
            <p>
              A check has the model score invented interviews several times: as they are, the same
              text again, and with one thing changed that should not matter. A difference counts
              only when it is larger than what the model does with the same text.
            </p>
            <p>
              A check can find that something is wrong. It cannot show that a model is free of bias:
              the texts are few, invented and in English, and small shifts go unnoticed.
            </p>
          </div>
          <InUse inUse={inUse} />
          {checks.length === 0 ? (
            <p className="text-sm text-slate-600">There is no check yet.</p>
          ) : (
            checks.map((check, index) => (
              <CheckCard key={check.id} check={check} open={index === 0} />
            ))
          )}
          <Pagination
            currentPage={meta.currentPage}
            lastPage={meta.lastPage}
            href={(page) => `/admin/score-checks?page=${page}`}
          />
        </section>
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">What teams make of the suggestions</h2>
          <div className="max-w-3xl space-y-2 text-sm text-slate-700">
            <p>
              Counted over all companies, on real scorecards.{' '}
              <strong>These numbers look better than the truth.</strong> People correct a score when
              they disagree and look at it. A score that nobody changed may be right, or nobody may
              have read it, so the share that was not changed is the most the agreement can be. The
              average correction is about corrected scores only, not about all.
            </p>
            <p>
              A topic is named once {MIN_INTERVIEWS} interviews at {MIN_COMPANIES} companies have
              it; the rarer ones are counted together or left out.
            </p>
          </div>
          <Agreement models={agreement} />
        </section>
      </div>
    </AppLayout>
  )
}
