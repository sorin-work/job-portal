import { router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import { MonthPicker, UnknownCostNote, UsageTable } from '~/components/llm_usage'
import { Button, Card, Field, Select, TextInput } from '~/components/ui'
import {
  LLM_BUDGET_MAX,
  costInDollars,
  costText,
  moneyText,
  type BudgetLevel,
  type UsageRow,
} from '@domain/llm_usage'

type Line = UsageRow & { label: string }

type CompanyLine = UsageRow & {
  id: number
  name: string
  hasOwnModel: boolean
  ownCalls: number
  budget: number | null
  isDefault: boolean
  level: BudgetLevel
}

type Props = {
  month: string
  months: string[]
  q: string
  purposes: Line[]
  connections: Line[]
  companies: CompanyLine[]
  withoutCompany: UsageRow
  defaultBudget: number | null
}

type Mode = 'default' | 'none' | 'amount'
const MODES: Record<Mode, string> = {
  default: 'The default',
  none: 'No limit',
  amount: 'An amount per month',
}

function BudgetForm(props: {
  url: string
  name: string
  label: string
  modes: Mode[]
  mode: Mode
  amount: number | null
  onDone?: () => void
}) {
  const form = useForm({
    mode: props.mode,
    dollars: props.amount === null ? '' : String(costInDollars(props.amount)),
  })
  const modeName = `${props.name}-mode`
  const amountName = `${props.name}-dollars`

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      mode: data.mode,
      dollars: data.mode === 'amount' ? data.dollars : undefined,
    }))
    form.put(props.url, { preserveScroll: true, onSuccess: props.onDone })
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <Field label={props.label} name={modeName} error={form.errors.mode}>
        <Select
          name={modeName}
          value={form.data.mode}
          onChange={(event) => form.setData('mode', event.target.value as Mode)}
        >
          {props.modes.map((mode) => (
            <option key={mode} value={mode}>
              {MODES[mode]}
            </option>
          ))}
        </Select>
      </Field>
      {form.data.mode === 'amount' ? (
        <Field label="US dollars" name={amountName} error={form.errors.dollars}>
          <TextInput
            name={amountName}
            type="number"
            required
            min={0}
            max={LLM_BUDGET_MAX}
            step="0.01"
            value={form.data.dollars}
            onChange={(event) => form.setData('dollars', event.target.value)}
          />
        </Field>
      ) : null}
      <Button disabled={form.processing}>Save</Button>
      {props.onDone ? (
        <Button type="button" variant="secondary" onClick={props.onDone}>
          Cancel
        </Button>
      ) : null}
    </form>
  )
}

const LEVELS: Record<BudgetLevel, { text: string; className: string } | null> = {
  ok: null,
  warning: { text: 'nearly used up', className: 'text-amber-700' },
  reached: { text: 'used up', className: 'text-red-700' },
}

function CompanyRow({ company, isNow }: { company: CompanyLine; isNow: boolean }) {
  const [editing, setEditing] = useState(false)
  // The budget is today's, so it says nothing about a month that is over.
  const level = isNow ? LEVELS[company.level] : null
  return (
    <>
      <tr>
        <th scope="row" className="px-4 py-3 font-normal">
          <span className="font-medium">{company.name}</span>
          {company.hasOwnModel || company.ownCalls > 0 ? (
            <span className="block text-xs text-slate-500">
              {company.hasOwnModel ? 'has its own model' : 'had its own model'}
              {company.ownCalls > 0 ? `, ${company.ownCalls} calls to it` : ''}
            </span>
          ) : null}
        </th>
        <td className="px-4 py-3 text-right tabular-nums">{company.calls}</td>
        <td className="px-4 py-3 text-right tabular-nums">{costText(company)}</td>
        <td className="px-4 py-3">
          {company.budget === null ? 'No limit' : moneyText(company.budget)}
          {company.isDefault ? <span className="text-slate-500"> (default)</span> : null}
          {level ? <span className={`block text-xs ${level.className}`}>{level.text}</span> : null}
        </td>
        <td className="px-4 py-3 text-right">
          <Button
            type="button"
            variant="link"
            aria-label={`Change the budget of ${company.name}`}
            aria-expanded={editing}
            onClick={() => setEditing(!editing)}
          >
            Change
          </Button>
        </td>
      </tr>
      {editing ? (
        <tr>
          <td colSpan={5} className="bg-slate-50 px-4 py-3">
            <BudgetForm
              url={`/admin/usage/companies/${company.id}/budget`}
              name={`company-${company.id}`}
              label={`Budget of ${company.name}`}
              modes={['default', 'none', 'amount']}
              mode={company.isDefault ? 'default' : company.budget === null ? 'none' : 'amount'}
              amount={company.isDefault ? null : company.budget}
              onDone={() => setEditing(false)}
            />
          </td>
        </tr>
      ) : null}
    </>
  )
}

export default function AdminUsage(props: Props) {
  const [q, setQ] = useState(props.q)
  const { withoutCompany } = props

  function search(event: FormEvent) {
    event.preventDefault()
    router.get('/admin/usage', { month: props.month, ...(q ? { q } : {}) })
  }

  return (
    <AppLayout title="AI usage" wide>
      <h1 className="mb-4 text-2xl font-semibold">AI usage</h1>
      <AdminNav />
      <p className="mb-6 max-w-3xl text-sm text-slate-600">
        What the models of this site cost, worked out from the tokens and the price of each model.
        The bill of the provider is what counts. Months are in UTC.
      </p>

      <div className="space-y-8">
        <MonthPicker month={props.month} months={props.months} href="/admin/usage" q={props.q} />

        <section>
          <h2 className="mb-2 text-lg font-semibold">By purpose</h2>
          <Card className="p-0">
            <UsageTable caption="Calls by purpose" first="For" rows={props.purposes} />
          </Card>
          <UnknownCostNote rows={props.purposes} />
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold">By model</h2>
          <Card className="p-0">
            <UsageTable caption="Calls by model" first="Model" rows={props.connections} />
          </Card>
        </section>

        <section>
          <h2 className="mb-2 text-lg font-semibold">By company</h2>
          <Card className="mb-4 space-y-3">
            <BudgetForm
              key={String(props.defaultBudget)}
              url="/admin/usage/budget"
              name="default"
              label="Budget of every company without its own"
              modes={['none', 'amount']}
              mode={props.defaultBudget === null ? 'none' : 'amount'}
              amount={props.defaultBudget}
            />
            <p className="text-xs text-slate-500">
              Owners get an email at 80 percent and when it is used up. Then new interviews,
              scorecards, drafts and checks wait until the next month, and interviews that have
              started go on. With 0 a company can only use a model of its own.
            </p>
          </Card>
          <form onSubmit={search} className="mb-4 flex max-w-md gap-2" role="search">
            <TextInput
              name="q"
              type="search"
              aria-label="Company name"
              placeholder="Company name"
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
            <Button variant="secondary">Search</Button>
          </form>
          <Card className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Costs and budgets by company</caption>
                <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Company
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Calls
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Cost
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Budget now
                    </th>
                    <th scope="col" className="px-4 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {props.companies.map((company) => (
                    <CompanyRow
                      key={company.id}
                      company={company}
                      isNow={props.month === props.months[0]}
                    />
                  ))}
                  <tr>
                    <th scope="row" className="px-4 py-3 font-normal">
                      No company
                      <span className="block text-xs text-slate-500">
                        CVs of candidates and tests of models
                      </span>
                    </th>
                    <td className="px-4 py-3 text-right tabular-nums">{withoutCompany.calls}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {costText(withoutCompany)}
                    </td>
                    <td className="px-4 py-3 text-slate-500">none</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
          {props.companies.length === 0 ? (
            <p className="mt-2 text-sm text-slate-600">
              {props.q
                ? 'No company has this name.'
                : 'No company used a model in this month. Search for one to give it a budget.'}
            </p>
          ) : null}
        </section>
      </div>
    </AppLayout>
  )
}
