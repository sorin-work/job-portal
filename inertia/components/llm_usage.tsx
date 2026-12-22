import { router } from '@inertiajs/react'
import { Field, Select, TextInput, cx } from '~/components/ui'
import {
  LLM_PRICE_MAX,
  addRows,
  costText,
  monthText,
  tokensText,
  type UsageRow,
} from '@domain/llm_usage'

export function priceText(prices: { inputPrice: number | null; outputPrice: number | null }) {
  if (prices.inputPrice === null || prices.outputPrice === null) return 'no price'
  return `$${prices.inputPrice} in and $${prices.outputPrice} out per million tokens`
}

/** What a model costs, for the forms of the site's models and a company's own. */
export function PriceFields(props: {
  input: string
  output: string
  errors: Partial<Record<'inputPrice' | 'outputPrice', string>>
  onChange: (field: 'inputPrice' | 'outputPrice', value: string) => void
}) {
  const field = (name: 'inputPrice' | 'outputPrice', label: string, value: string) => (
    <Field label={label} name={name} error={props.errors[name]}>
      <TextInput
        name={name}
        type="number"
        min={0}
        max={LLM_PRICE_MAX}
        step="any"
        value={value}
        onChange={(event) => props.onChange(name, event.target.value)}
      />
    </Field>
  )
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-slate-700">
        Price in US dollars per million tokens
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('inputPrice', 'Sent to the model', props.input)}
        {field('outputPrice', 'Written by the model', props.output)}
      </div>
      <p className="text-xs text-slate-500">
        From the price list of the provider, to count what calls cost. Enter 0 for a model that
        costs nothing. Leave both empty if you do not know; the cost is then shown as unknown. A new
        price counts from now on.
      </p>
    </fieldset>
  )
}

export function MonthPicker(props: { month: string; months: string[]; href: string; q?: string }) {
  return (
    <div className="w-48">
      <Field label="Month" name="month">
        <Select
          name="month"
          value={props.month}
          onChange={(event) =>
            router.get(props.href, {
              month: event.target.value,
              ...(props.q ? { q: props.q } : {}),
            })
          }
        >
          {props.months.map((month) => (
            <option key={month} value={month}>
              {monthText(month)}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  )
}

const cell = 'px-4 py-2 text-right tabular-nums'

/** Calls, tokens and costs, one line each and a sum. */
export function UsageTable(props: {
  caption: string
  first: string
  rows: Array<UsageRow & { label: string }>
}) {
  if (props.rows.length === 0) {
    return <p className="p-4 text-sm text-slate-600">No calls in this month.</p>
  }
  const sum = addRows(props.rows)
  const line = (row: UsageRow) => (
    <>
      <td className={cell}>{row.calls.toLocaleString('en-US')}</td>
      <td className={cell}>{row.failed.toLocaleString('en-US')}</td>
      <td className={cell}>{tokensText(row.inputTokens, row.uncounted)}</td>
      <td className={cell}>{tokensText(row.outputTokens, row.uncounted)}</td>
      <td className={cell}>{costText(row)}</td>
    </>
  )
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{props.caption}</caption>
        <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
          <tr>
            <th scope="col" className="px-4 py-3">
              {props.first}
            </th>
            {['Calls', 'Failed', 'Tokens sent', 'Tokens written', 'Cost'].map((name) => (
              <th key={name} scope="col" className="px-4 py-3 text-right">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {props.rows.map((row) => (
            <tr key={row.label}>
              <th scope="row" className="px-4 py-2 font-normal">
                {row.label}
              </th>
              {line(row)}
            </tr>
          ))}
        </tbody>
        {props.rows.length > 1 ? (
          <tfoot className="border-t border-slate-200 font-medium">
            <tr>
              <th scope="row" className="px-4 py-2 font-medium">
                Together
              </th>
              {line(sum)}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  )
}

export function UnknownCostNote({ rows }: { rows: UsageRow[] }) {
  const { unknownCost } = addRows(rows)
  if (unknownCost === 0) return null
  return (
    <p className="mt-2 text-xs text-slate-500">
      The cost of {unknownCost} {unknownCost === 1 ? 'call is' : 'calls are'} not known, because the
      model has no price or its server did not count the tokens. It is in none of the sums and not
      in the budget.
    </p>
  )
}

/** How much of the budget is used. The words next to it say the same. */
export function BudgetBar({ spent, amount }: { spent: number; amount: number }) {
  const percent = amount === 0 ? 100 : Math.min(100, Math.floor((spent / amount) * 100))
  return (
    <div
      role="meter"
      aria-label="Used of the budget"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="h-2 overflow-hidden rounded-full bg-slate-200"
    >
      <div
        className={cx(
          'h-full',
          percent >= 100 ? 'bg-red-600' : percent >= 80 ? 'bg-amber-500' : 'bg-brand-600'
        )}
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}
