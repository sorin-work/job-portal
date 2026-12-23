import { Link, router } from '@inertiajs/react'
import type { ReactNode } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Card, Field, Select, cx } from '~/components/ui'
import { MonthCharts, StageDaysChart, WentOnChart } from '~/components/hiring_charts'
import { companyWithClient } from '@domain/house'
import {
  LONGEST_SHOWN,
  PART_NOTES,
  PERIODS,
  STEP_KINDS,
  STEP_MEASURES,
  WAITING_STAGES,
  wentOnText,
  type HiringReport,
  type Period,
  type StepNumbers,
  type WaitingStage,
} from '@domain/hiring_report'
import { monthText } from '@domain/llm_usage'
import { STAGE_LABELS } from '@domain/pipeline'
import { SMALL_GROUP, daysText, timeText, type Times } from '@domain/waiting_times'

type Waiting = HiringReport['waiting']
type Props = {
  period: Period
  since: string | null
  jobId: number | null
  jobs: Array<{
    id: number
    title: string
    client: string | null
    status: string
    since: string | null
  }>
  verdict: { stage: WaitingStage | null; text: string }
  report: Omit<HiringReport, 'waiting'> & {
    waiting: Omit<Waiting, 'longest'> & {
      longest: Array<Waiting['longest'][number] & { name: string; job: string }>
    }
  }
  monthsLeftOut: number
  steps: StepNumbers[]
}

const number = (value: number) => value.toLocaleString('en-GB')

/** Adverts are often copies with the same title: the month tells them apart. */
function jobName(job: Props['jobs'][number]) {
  const details = [
    job.since ? `from ${monthText(job.since.slice(0, 7))}` : null,
    job.status === 'published' ? null : job.status,
  ].filter(Boolean)
  return `${companyWithClient(job.title, job.client)} (${details.join(', ') || job.status})`
}

/** A heading that says whom the numbers below are about. */
function Section(props: { title: string; who: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="text-lg font-semibold">{props.title}</h2>
      <p className="mb-4 text-xs text-slate-600">{props.who}</p>
      {props.children}
    </Card>
  )
}

function Table(props: { caption: string; head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <caption className="sr-only">{props.caption}</caption>
        <thead>
          <tr className="border-b border-slate-200 text-slate-600">
            {props.head.map((title, index) => (
              <th
                key={title}
                scope="col"
                className={cx('px-2 py-2 font-medium', index === 0 ? 'text-left' : 'text-right')}
              >
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{props.children}</tbody>
      </table>
    </div>
  )
}

function Row(props: { name: string; mark?: boolean; cells: ReactNode[] }) {
  return (
    <tr className={props.mark ? 'bg-brand-50' : undefined}>
      <th scope="row" className="px-2 py-2 text-left font-medium whitespace-nowrap">
        {props.name}
      </th>
      {props.cells.map((cell, index) => (
        <td key={index} className="px-2 py-2 text-right tabular-nums">
          {cell}
        </td>
      ))}
    </tr>
  )
}

function Tile(props: { label: string; value: string; note: string }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-slate-600">{props.label}</p>
      <p className="my-1 text-2xl font-semibold">{props.value}</p>
      <p className="text-xs text-slate-600">{props.note}</p>
    </Card>
  )
}

function hireNote(times: Times) {
  if (times.count === 0) return 'Nobody was hired in this period'
  const slow = times.slow ? `, one in five took longer than ${daysText(times.slow.days)}` : ''
  return times.count === 1 ? '1 hire' : `Half of ${number(times.count)} hires${slow}`
}

function Filters({ period, jobId, jobs }: Props) {
  const show = (job: string, wanted: string) =>
    router.get('/employer/hiring', { ...(job ? { job } : {}), period: wanted })
  const job = jobId === null ? '' : String(jobId)
  const file = new URLSearchParams({ ...(job ? { job } : {}), period })
  return (
    <div className="mb-6 flex flex-wrap items-end gap-4">
      <div className="w-40">
        <Field label="Period" name="period">
          <Select name="period" value={period} onChange={(event) => show(job, event.target.value)}>
            {(['3', '6', '12', 'all'] as const).map((key) => (
              <option key={key} value={key}>
                {PERIODS[key]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="w-full sm:w-96">
        <Field label="Advert" name="job">
          <Select name="job" value={job} onChange={(event) => show(event.target.value, period)}>
            <option value="">All adverts together</option>
            {jobs.map((row) => (
              <option key={row.id} value={row.id}>
                {jobName(row)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <a
        href={`/employer/hiring.csv?${file}`}
        className="py-2 text-sm text-brand-700 hover:underline"
      >
        Download as CSV
      </a>
    </div>
  )
}

function WaitingNow({
  waiting,
  jobId,
}: {
  waiting: Props['report']['waiting']
  jobId: number | null
}) {
  const nobody = waiting.stages.every((row) => row.count === 0)
  return (
    <Section title="Who waits right now" who={PART_NOTES.now}>
      {nobody ? (
        <p className="text-sm text-slate-600">Nobody is waiting.</p>
      ) : (
        <div className="grid gap-8 md:grid-cols-2">
          <div className="min-w-0">
            <Table
              caption="Applicants who wait now, by stage"
              head={['Stage', 'Waiting', 'Half for at least', 'Longest']}
            >
              {waiting.stages.map((row) => (
                <Row
                  key={row.stage}
                  name={STAGE_LABELS[row.stage]}
                  cells={[
                    jobId !== null && row.count > 0 ? (
                      <Link
                        href={`/employer/jobs/${jobId}/applicants?stage=${row.stage}`}
                        className="text-brand-700 underline"
                        aria-label={`${row.count} waiting in ${STAGE_LABELS[row.stage]}`}
                      >
                        {number(row.count)}
                      </Link>
                    ) : (
                      number(row.count)
                    ),
                    timeText(row.half),
                    row.longest === null ? '–' : daysText(row.longest),
                  ]}
                />
              ))}
            </Table>
          </div>
          <div className="min-w-0">
            <h3 className="mb-2 text-sm font-medium">
              {waiting.longest.length === LONGEST_SHOWN
                ? `The ${LONGEST_SHOWN} who wait the longest`
                : 'The longest first'}
            </h3>
            <ul className="divide-y divide-slate-100 text-sm">
              {waiting.longest.map((row) => (
                <li key={row.id} className="flex justify-between gap-4 py-2">
                  <span className="min-w-0">
                    <Link
                      href={`/employer/applications/${row.id}`}
                      className="font-medium text-brand-700 hover:underline"
                    >
                      {row.name}
                    </Link>
                    {jobId === null ? (
                      <span className="block truncate text-slate-600">{row.job}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-right">
                    {daysText(row.days)}
                    <span className="block text-slate-600">{STAGE_LABELS[row.stage]}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {waiting.gone > 0 ? (
        <p className="mt-4 text-sm text-slate-600">
          {waiting.gone === 1
            ? '1 more application is in a stage, but its candidate deleted the account, so nobody waits.'
            : `${number(waiting.gone)} more applications are in a stage, but their candidates deleted the account, so nobody waits.`}
        </p>
      ) : null}
    </Section>
  )
}

function Steps({ steps }: { steps: StepNumbers[] }) {
  if (steps.length === 0) return null
  const measures = Object.entries(STEP_MEASURES) as Array<[keyof typeof STEP_MEASURES, string]>
  return (
    <Section title="Interviews and other steps" who={PART_NOTES.applied}>
      <Table
        caption="Interviews, coding exercises and video questions"
        head={['Step', ...measures.map(([, title]) => title)]}
      >
        {steps.map((row) => (
          <Row
            key={row.kind}
            name={STEP_KINDS[row.kind]}
            cells={measures.map(([key]) => (row[key] === null ? 'not recorded' : number(row[key])))}
          />
        ))}
      </Table>
      <p className="mt-3 text-sm text-slate-600">
        Something sent a second time counts once, as it is now. The steps of candidates who deleted
        their account are deleted, so they are missing here.
      </p>
    </Section>
  )
}

function Months({ report, monthsLeftOut }: Pick<Props, 'report' | 'monthsLeftOut'>) {
  const { months } = report
  return (
    <Section
      title="Month by month"
      who="Months begin at midnight UTC. The last one is not over yet."
    >
      <MonthCharts months={months} />
      <details className="mt-6">
        <summary className="cursor-pointer text-sm text-brand-700">
          The same as a table, with every stage
        </summary>
        <p className="my-3 text-sm text-slate-600">
          Days until half of those who applied in that month had left the stage, and in brackets how
          many came into it.
        </p>
        <Table
          caption="Applications, hires and days per stage by month"
          head={['Month', 'Applied', 'Hired', ...WAITING_STAGES.map((s) => STAGE_LABELS[s])]}
        >
          {[...months].reverse().map((row) => (
            <Row
              key={row.month}
              name={monthText(row.month)}
              cells={[
                number(row.applied),
                number(row.hired),
                ...WAITING_STAGES.map((stage) => {
                  const { half, count } = row.stages[stage]
                  return half ? `${timeText(half)} (${number(count)})` : '–'
                }),
              ]}
            />
          ))}
        </Table>
      </details>
      {monthsLeftOut > 0 ? (
        <p className="mt-3 text-sm text-slate-600">
          {monthsLeftOut === 1 ? 'One earlier month is' : `${monthsLeftOut} earlier months are`}{' '}
          only in the CSV.
        </p>
      ) : null}
    </Section>
  )
}

function HowItIsCounted() {
  return (
    <details className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-700 shadow-sm">
      <summary className="cursor-pointer font-semibold">How this is counted</summary>
      <ul className="mt-3 list-disc space-y-2 pl-5">
        <li>
          <strong>Days in a stage</strong> run from coming into it to leaving it, weekends included.
          Somebody who comes back to a stage adds the days to those from before. In Interview and
          Offer it may be the candidate who takes the time.
        </li>
        <li>
          <strong>Still waiting</strong> counts too, with the days so far. Without them a slow stage
          would look fast, because only the quick ones are over. While too few have left, it says
          &ldquo;more than&rdquo;.
        </li>
        <li>
          <strong>Went on</strong> means that they were in a later stage afterwards, or hired.
          Moving them back does not undo that. Somebody who skipped a stage does not count in it.
        </li>
        <li>
          <strong>Withdrew</strong> is neither rejected nor stuck, and includes deleted accounts.
          Their days count until then, and they are left out of the share who went on.
        </li>
        <li>
          <strong>From publishing to hire</strong> starts on the first day the advert was up, also
          when it was closed and put back up later. A copy of an advert starts anew.
        </li>
        <li>
          Fewer than {SMALL_GROUP} applicants are shown as counts and not as percentages, and
          nothing is said about the slowest among them.
        </li>
        <li>
          All of this is about the process. There are no numbers per member of the team and none
          that split candidates by who they are.
        </li>
      </ul>
    </details>
  )
}

export default function Hiring(props: Props) {
  const { report, verdict, jobId } = props
  const since = props.since
    ? `since ${new Date(props.since).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`
    : 'since the beginning'
  return (
    <AppLayout title="Where hiring gets stuck" wide>
      <Link href="/employer" className="text-sm text-brand-700 hover:underline">
        Dashboard
      </Link>
      <h1 className="mb-6 text-2xl font-semibold">Where hiring gets stuck</h1>
      <Filters {...props} />

      <p className="mb-6 max-w-3xl border-l-4 border-brand-600 pl-4 text-lg">{verdict.text}</p>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <Tile label="Applied" value={number(report.applied)} note={`In the period, ${since}`} />
        <Tile
          label="Hired"
          value={number(report.hired)}
          note="In the period, whenever they applied"
        />
        <Tile
          label="From application to hire"
          value={timeText(report.toHire.half)}
          note={hireNote(report.toHire)}
        />
        <Tile
          label="From publishing to hire"
          value={timeText(report.fromAdvert.half)}
          note={hireNote(report.fromAdvert)}
        />
      </div>

      <div className="space-y-6">
        {report.applied > 0 ? (
          <>
            <Section title="Days in each stage" who={PART_NOTES.applied}>
              <StageDaysChart stages={report.stages} />
              <div className="mt-4">
                <Table
                  caption="Days in each stage"
                  head={[
                    'Stage',
                    'Came into it',
                    'Half had left after',
                    'One in five takes longer than',
                  ]}
                >
                  {report.stages.map((row) => (
                    <Row
                      key={row.stage}
                      name={STAGE_LABELS[row.stage]}
                      mark={row.stage === verdict.stage}
                      cells={[
                        number(row.came),
                        timeText(row.times.half),
                        row.times.slow
                          ? timeText(row.times.slow).replace(/^more than /, '')
                          : row.came > 0
                            ? 'too few'
                            : '–',
                      ]}
                    />
                  ))}
                </Table>
              </div>
            </Section>

            <Section title="Who went on" who={PART_NOTES.applied}>
              <WentOnChart stages={report.stages} />
              <div className="mt-4">
                <Table
                  caption="Who went on from each stage"
                  head={[
                    'Stage',
                    'Came into it',
                    'Went on',
                    'Not decided yet',
                    'Rejected',
                    'Withdrew',
                    'Went on, of those decided',
                  ]}
                >
                  {report.stages.map((row) => (
                    <Row
                      key={row.stage}
                      name={STAGE_LABELS[row.stage]}
                      cells={[
                        number(row.came),
                        number(row.wentOn),
                        number(row.open),
                        number(row.rejected),
                        number(row.left),
                        wentOnText(row),
                      ]}
                    />
                  ))}
                </Table>
              </div>
              <p className="mt-3 text-sm text-slate-600">
                Everybody comes in as New. From Offer, &ldquo;went on&rdquo; means hired.
              </p>
            </Section>
          </>
        ) : null}

        <WaitingNow waiting={report.waiting} jobId={jobId} />
        <Steps steps={props.steps} />
        <Months report={report} monthsLeftOut={props.monthsLeftOut} />
        <HowItIsCounted />
      </div>
    </AppLayout>
  )
}
