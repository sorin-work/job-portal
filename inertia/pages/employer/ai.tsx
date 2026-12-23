import { Link } from '@inertiajs/react'
import { useState } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Field, Select } from '~/components/ui'
import { UseCards, type ExplainedUse } from '~/components/what_ai_does'
import { AUDITOR_MONTHS_MAX, auditorPeriodProblem } from '@domain/auditor_file'
import { monthText } from '@domain/llm_usage'

type Props = {
  uses: ExplainedUse[]
  publicPage: string | null
  /** Null for whoever may not have the file. Newest first. */
  months: string[] | null
}

function MonthField(props: {
  label: string
  name: string
  months: string[]
  value: string
  onChange: (month: string) => void
}) {
  return (
    <Field label={props.label} name={props.name}>
      <Select
        name={props.name}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      >
        {props.months.map((month) => (
          <option key={month} value={month}>
            {monthText(month)}
          </option>
        ))}
      </Select>
    </Field>
  )
}

function AuditorFile({ months }: { months: string[] }) {
  const [from, setFrom] = useState(months[Math.min(2, months.length - 1)])
  const [to, setTo] = useState(months[0])
  const problem = auditorPeriodProblem({ from, to }, new Date())
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">The file for an auditor</h2>
      <p className="text-sm text-slate-700">
        Which model suggested what in these months, with which instructions, what a person changed,
        and what came next. For questions about the EU AI Act, for a works council or for your own
        check. It is no legal advice and does not say that you keep a law.
      </p>
      {/* A plain form, because the answer is a file and not a page. */}
      <form action="/employer/ai/file" method="get" className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <MonthField label="From" name="from" months={months} value={from} onChange={setFrom} />
          <MonthField
            label="To and including"
            name="to"
            months={months}
            value={to}
            onChange={setTo}
          />
        </div>
        {problem ? (
          <p role="alert" className="text-sm text-red-700">
            {problem}
          </p>
        ) : null}
        <Button disabled={problem !== null}>Download the file</Button>
      </form>
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
        <li>A ZIP with tables (CSV) and a text that explains each column.</li>
        <li>
          Applicants are numbers, colleagues are roles, and nothing anybody wrote is in it. Whoever
          can open your applicants here can still find a person by the days and scores, so treat it
          like other data about people.
        </li>
        <li>
          Deleted accounts are counted, and what was not recorded says so. We do not keep the file:
          the activity log has that you made it.
        </li>
        <li>Months are in UTC, {AUDITOR_MONTHS_MAX} at most in one file.</li>
      </ul>
    </Card>
  )
}

export default function EmployerAi({ uses, publicPage, months }: Props) {
  return (
    <AppLayout title="What AI does here" wide>
      <Link href="/employer/company" className="text-sm text-brand-700 hover:underline">
        Company
      </Link>
      <h1 className="text-2xl font-semibold">What AI does here</h1>
      <p className="mt-1 mb-6 max-w-3xl text-sm text-slate-600">
        This page is made from the settings that are in use for your company right now. What is
        switched off is not on it.
        {publicPage ? (
          <>
            {' '}
            Candidates can read{' '}
            <a href={publicPage} className="text-brand-700 hover:underline">
              the same without the names of the models
            </a>
            , from your public page and before an interview.
          </>
        ) : null}
      </p>
      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <UseCards uses={uses} />
        </div>
        {months ? <AuditorFile months={months} /> : null}
      </div>
    </AppLayout>
  )
}
