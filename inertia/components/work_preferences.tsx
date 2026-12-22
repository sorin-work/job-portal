import { router, useForm } from '@inertiajs/react'
import { useMemo, useState, type FormEvent } from 'react'
import {
  HOURS_PER_WEEK,
  MAX_WORK_PERMITS,
  PAY_ASSUMPTIONS,
  PERMIT_COUNTRIES,
  WORKING_DAY,
  calendarDate,
  comparePay,
  convertPay,
  countryName,
  describePreferences,
  formatCalendarDate,
  formatPay,
  formatTimeZone,
  hasAvailabilityFilter,
  overlapHours,
  sharedPreferences,
  timeZones,
  unanswered,
  type AvailabilityFilter,
  type Pay,
  type PreferenceAnswers,
  type SharedPreferences,
} from '@domain/availability'
import {
  CURRENCIES,
  EMPLOYMENT_TYPES,
  REMOTE_POLICIES,
  SALARY_PERIODS,
  keysOf,
  type SalaryPeriod,
} from '@domain/job_options'
import type { SalaryRange } from '@domain/salary'
import { Button, Card, Field, Select, TextInput } from '~/components/ui'

/** The answers as the inputs hold them. */
export type PreferencesForm = {
  availableFrom: string
  hoursPerWeek: string
  minPay: string
  minPayCurrency: string
  minPayPeriod: SalaryPeriod
  shareMinPay: boolean
  employmentTypes: PreferenceAnswers['employmentTypes']
  remotePolicies: PreferenceAnswers['remotePolicies']
  timeZone: string
  workPermits: Array<{ country: string; needed: '' | 'yes' | 'no' }>
}

export function preferencesForm(answers: PreferenceAnswers | null): PreferencesForm {
  return {
    availableFrom: answers?.availableFrom ?? '',
    hoursPerWeek: answers?.hoursPerWeek?.toString() ?? '',
    minPay: answers?.minPay?.amount.toString() ?? '',
    minPayCurrency: answers?.minPay?.currency ?? 'EUR',
    minPayPeriod: answers?.minPay?.period ?? 'year',
    shareMinPay: answers?.shareMinPay ?? false,
    employmentTypes: answers?.employmentTypes ?? [],
    remotePolicies: answers?.remotePolicies ?? [],
    timeZone: answers?.timeZone ?? '',
    workPermits: (answers?.workPermits ?? []).map((permit) => ({
      country: permit.country,
      needed: permit.needed ? 'yes' : 'no',
    })),
  }
}

/** What is posted: empty fields are left out, and so are half-made rows. */
export function preferencesPayload(form: PreferencesForm) {
  return {
    availableFrom: form.availableFrom || undefined,
    hoursPerWeek: form.hoursPerWeek || undefined,
    ...(form.minPay
      ? {
          minPay: form.minPay,
          minPayCurrency: form.minPayCurrency,
          minPayPeriod: form.minPayPeriod,
        }
      : {}),
    shareMinPay: form.shareMinPay,
    employmentTypes: form.employmentTypes,
    remotePolicies: form.remotePolicies,
    timeZone: form.timeZone || undefined,
    workPermits: form.workPermits
      .filter((permit) => permit.country)
      .map((permit) => ({
        country: permit.country,
        needed: permit.needed ? permit.needed === 'yes' : undefined,
      })),
  }
}

/** For an application: a minimum pay that is not shared stays in the browser. */
export function applicationPreferencesPayload(form: PreferencesForm) {
  return preferencesPayload(form.shareMinPay ? form : { ...form, minPay: '' })
}

function payOf(form: PreferencesForm): Pay | null {
  const amount = Number(form.minPay)
  return amount > 0 ? { amount, currency: form.minPayCurrency, period: form.minPayPeriod } : null
}

/** What an employer would see of the form as it is filled in now. */
function previewOf(form: PreferencesForm): SharedPreferences | null {
  return sharedPreferences({
    availableFrom: form.availableFrom || null,
    hoursPerWeek: Number(form.hoursPerWeek) || null,
    minPay: payOf(form),
    shareMinPay: form.shareMinPay,
    employmentTypes: form.employmentTypes,
    remotePolicies: form.remotePolicies,
    timeZone: form.timeZone || null,
    workPermits: form.workPermits
      .filter((permit) => permit.country && permit.needed)
      .map((permit) => ({ country: permit.country, needed: permit.needed === 'yes' })),
  })
}

function Choices<K extends string>(props: {
  legend: string
  options: Record<K, string>
  value: K[]
  error?: string
  onChange: (value: K[]) => void
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">{props.legend}</legend>
      <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        {(Object.entries(props.options) as Array<[K, string]>).map(([key, label]) => (
          <label key={key} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={props.value.includes(key)}
              onChange={(e) =>
                props.onChange(
                  e.target.checked ? [...props.value, key] : props.value.filter((v) => v !== key)
                )
              }
            />
            {label}
          </label>
        ))}
      </div>
      {props.error ? <p className="text-sm text-red-700">{props.error}</p> : null}
    </fieldset>
  )
}

function WorkPermits(props: {
  value: PreferencesForm['workPermits']
  error?: string
  onChange: (value: PreferencesForm['workPermits']) => void
}) {
  const { value, onChange } = props
  const countries = useMemo(() => {
    const [union, ...rest] = PERMIT_COUNTRIES.map((code) => ({ code, name: countryName(code) }))
    return [union, ...rest.sort((a, b) => a.name.localeCompare(b.name))]
  }, [])
  const change = (index: number, permit: Partial<(typeof value)[number]>) =>
    onChange(value.map((old, i) => (i === index ? { ...old, ...permit } : old)))

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-slate-700">Permission to work</legend>
      <p className="text-xs text-slate-500">
        Only whether you may work in a country, not your nationality.
      </p>
      {value.map((permit, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <Select
            className="min-w-44 flex-1"
            aria-label={`Country ${index + 1}`}
            value={permit.country}
            onChange={(e) => change(index, { country: e.target.value })}
          >
            <option value="">Choose a country</option>
            {countries.map(({ code, name }) => (
              <option
                key={code}
                value={code}
                disabled={code !== permit.country && value.some((v) => v.country === code)}
              >
                {name}
              </option>
            ))}
          </Select>
          <Select
            className="min-w-44 flex-1"
            aria-label={`Permission to work in country ${index + 1}`}
            value={permit.needed}
            onChange={(e) => change(index, { needed: e.target.value as (typeof permit)['needed'] })}
          >
            <option value="">Choose an answer</option>
            <option value="no">I can work there already</option>
            <option value="yes">I would need a work permit</option>
          </Select>
          <button
            type="button"
            className="text-sm text-red-700 hover:underline"
            aria-label={`Remove country ${index + 1}`}
            onClick={() => onChange(value.filter((_, i) => i !== index))}
          >
            Remove
          </button>
        </div>
      ))}
      {props.error ? <p className="text-sm text-red-700">{props.error}</p> : null}
      {value.length < MAX_WORK_PERMITS ? (
        <button
          type="button"
          className="text-sm text-brand-700 hover:underline"
          onClick={() => onChange([...value, { country: '', needed: '' }])}
        >
          Add a country
        </button>
      ) : null}
    </fieldset>
  )
}

function PayInputs(props: {
  value: PreferencesForm
  prefix: string
  error?: string
  hint: string
  onChange: (value: Partial<PreferencesForm>) => void
}) {
  const { value, prefix, onChange } = props
  return (
    <Field label="Minimum pay" name={`${prefix}minPay`} error={props.error} hint={props.hint}>
      <div className="grid grid-cols-3 gap-2 md:w-2/3">
        <TextInput
          name={`${prefix}minPay`}
          type="number"
          min={1}
          value={value.minPay}
          onChange={(e) => onChange({ minPay: e.target.value })}
        />
        <Select
          name={`${prefix}minPayCurrency`}
          aria-label="Currency"
          value={value.minPayCurrency}
          onChange={(e) => onChange({ minPayCurrency: e.target.value })}
        >
          {CURRENCIES.map((currency) => (
            <option key={currency}>{currency}</option>
          ))}
        </Select>
        <Select
          name={`${prefix}minPayPeriod`}
          aria-label="Period"
          value={value.minPayPeriod}
          onChange={(e) => onChange({ minPayPeriod: e.target.value as SalaryPeriod })}
        >
          {keysOf(SALARY_PERIODS).map((period) => (
            <option key={period} value={period}>
              {SALARY_PERIODS[period]}
            </option>
          ))}
        </Select>
      </div>
    </Field>
  )
}

function PreferenceFields(props: {
  value: PreferencesForm
  errors: Record<string, string>
  prefix?: string
  pay: React.ReactNode
  onChange: (value: Partial<PreferencesForm>) => void
}) {
  const { value, onChange, prefix = '' } = props
  const error = (name: string) =>
    props.errors[`${prefix}${name}`] ??
    Object.entries(props.errors).find(([key]) => key.startsWith(`${prefix}${name}.`))?.[1]
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone
  const zones = useMemo(
    // A browser can know a zone by its older name; what is saved stays listed.
    () => [...new Set([...timeZones(), here, value.timeZone])].filter(Boolean).sort(),
    [here, value.timeZone]
  )

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="Earliest start"
          name={`${prefix}availableFrom`}
          error={error('availableFrom')}
          hint="Today or earlier means right away."
        >
          <TextInput
            name={`${prefix}availableFrom`}
            type="date"
            value={value.availableFrom}
            onChange={(e) => onChange({ availableFrom: e.target.value })}
          />
        </Field>
        <Field
          label="Hours per week"
          name={`${prefix}hoursPerWeek`}
          error={error('hoursPerWeek')}
          hint="The most you want to work."
        >
          <TextInput
            name={`${prefix}hoursPerWeek`}
            type="number"
            {...HOURS_PER_WEEK}
            value={value.hoursPerWeek}
            onChange={(e) => onChange({ hoursPerWeek: e.target.value })}
          />
        </Field>
      </div>
      {props.pay}
      <Choices
        legend="Kinds of employment"
        options={EMPLOYMENT_TYPES}
        value={value.employmentTypes}
        error={error('employmentTypes')}
        onChange={(employmentTypes) => onChange({ employmentTypes })}
      />
      <Choices
        legend="Place of work"
        options={REMOTE_POLICIES}
        value={value.remotePolicies}
        error={error('remotePolicies')}
        onChange={(remotePolicies) => onChange({ remotePolicies })}
      />
      <Field label="Time zone you work in" name={`${prefix}timeZone`} error={error('timeZone')}>
        <Select
          name={`${prefix}timeZone`}
          value={value.timeZone}
          onChange={(e) => onChange({ timeZone: e.target.value })}
        >
          <option value="">Not said</option>
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {formatTimeZone(zone)}
            </option>
          ))}
        </Select>
      </Field>
      {here && value.timeZone !== here ? (
        <button
          type="button"
          className="text-sm text-brand-700 hover:underline"
          onClick={() => onChange({ timeZone: here })}
        >
          Use this device's: {formatTimeZone(here)}
        </button>
      ) : null}
      <WorkPermits
        value={value.workPermits}
        error={error('workPermits')}
        onChange={(workPermits) => onChange({ workPermits })}
      />
    </div>
  )
}

/** The section of the profile page, a form of its own. */
export function WorkPreferencesForm(props: {
  preferences: { openToWork: boolean; answers: PreferenceAnswers | null }
}) {
  const form = useForm({
    openToWork: props.preferences.openToWork,
    ...preferencesForm(props.preferences.answers),
  })
  const errors = form.errors as Record<string, string>
  const change = (value: Partial<PreferencesForm>) =>
    form.setData((data) => ({ ...data, ...value }))

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({ openToWork: data.openToWork, ...preferencesPayload(data) }))
    form.put('/profile/preferences', { preserveScroll: true })
  }

  return (
    <Card className="mt-6">
      <h2 className="mb-1 text-lg font-semibold">Availability and work preferences</h2>
      <p className="mb-4 text-sm text-slate-600">
        All of it is optional. It fills in the application form, where you can change it for each
        advert before you send it.
      </p>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.data.openToWork}
              onChange={(e) => form.setData('openToWork', e.target.checked)}
            />
            I am open to work
          </label>
          <p className="text-xs text-slate-500">
            Not part of an application, and nobody can search for candidates.
          </p>
        </div>
        <PreferenceFields
          value={form.data}
          errors={errors}
          onChange={change}
          pay={
            <div className="space-y-2">
              <PayInputs
                value={form.data}
                prefix=""
                error={errors.minPay ?? errors.minPayCurrency ?? errors.minPayPeriod}
                hint="A whole number, before tax. Private unless you share it below."
                onChange={change}
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.data.shareMinPay}
                  onChange={(e) => change({ shareMinPay: e.target.checked })}
                />
                Share my minimum pay with employers
              </label>
              <p className="text-xs text-slate-500">
                Employers tend to offer no more than the minimum they know. While this is off they
                are not told that you have one.
              </p>
            </div>
          }
        />
        <Button disabled={form.processing}>Save preferences</Button>
      </form>
    </Card>
  )
}

/**
 * The section of the apply form: closed, with a line that says what will be
 * sent, so nobody shares something they did not see.
 */
export function ApplicationPreferences(props: {
  company: string
  salary: SalaryRange
  value: PreferencesForm
  errors: Record<string, string>
  onChange: (value: PreferencesForm) => void
}) {
  const { value } = props
  const [opened, setOpened] = useState(false)
  const failed = Object.keys(props.errors).some((key) => key.startsWith('preferences'))
  const change = (changes: Partial<PreferencesForm>) => props.onChange({ ...value, ...changes })
  const preview = previewOf(value)
  const pay = payOf(value)
  const top = props.salary.max
  const offered: Pay | null =
    top !== null && props.salary.currency
      ? { amount: top, currency: props.salary.currency, period: props.salary.period ?? 'year' }
      : null

  return (
    <Card>
      <details
        open={opened || failed}
        onToggle={(e) => setOpened(e.currentTarget.open)}
        // The browser cannot point at an invalid field in a closed section.
        onInvalidCapture={() => setOpened(true)}
      >
        <summary className="cursor-pointer">
          <span className="font-semibold">Availability and preferences (optional)</span>
          <span className="mt-1 block text-sm text-slate-600">
            {preview
              ? `Sent with your application: ${describePreferences(preview)
                  .map((row) => `${row.label.toLowerCase()}: ${row.value}`)
                  .join('; ')}.`
              : 'Nothing filled in. Say when you can start and how much you want to work.'}
          </span>
        </summary>
        <div className="mt-4 space-y-4">
          <p className="text-sm text-slate-600">
            Changes here are for this application only; your profile stays as it is.
          </p>
          <PreferenceFields
            value={value}
            errors={props.errors}
            prefix="preferences."
            onChange={change}
            pay={
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={value.shareMinPay}
                    onChange={(e) => change({ shareMinPay: e.target.checked })}
                  />
                  Share my minimum pay with {props.company}
                </label>
                {value.shareMinPay ? (
                  <PayInputs
                    value={value}
                    prefix="preferences."
                    error={
                      props.errors['preferences.minPay'] ??
                      props.errors['preferences.minPayCurrency'] ??
                      props.errors['preferences.minPayPeriod']
                    }
                    hint="A whole number, before tax."
                    onChange={change}
                  />
                ) : (
                  <p className="text-xs text-slate-500">
                    Not sent, and {props.company} is not told that you have one.
                  </p>
                )}
                {pay && offered && (comparePay(offered, pay) ?? 0) < 0 ? (
                  <p className="text-sm text-amber-700">
                    This advert names {formatPay(offered)} at most, less than your minimum of{' '}
                    {formatPay(pay)}
                    {offered.period === pay.period
                      ? ''
                      : ` (compared at ${PAY_ASSUMPTIONS.hoursPerWeek} hours a week)`}
                    .
                  </p>
                ) : null}
              </div>
            }
          />
        </div>
      </details>
    </Card>
  )
}

/** Label and value, for the candidate's and the employer's application page. */
export function PreferenceList(props: { preferences: SharedPreferences }) {
  return (
    <dl className="space-y-2 text-sm">
      {describePreferences(props.preferences).map((row) => (
        <div key={row.label}>
          <dt className="text-slate-500">{row.label}</dt>
          <dd>{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The employer's card on an application. */
export function ApplicantPreferences(props: {
  preferences: SharedPreferences | null
  salaryPeriod: SalaryPeriod | null
}) {
  const { preferences, salaryPeriod } = props
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <Card>
      <h2 className="mb-2 font-semibold">Availability and preferences</h2>
      {preferences ? (
        <>
          <PreferenceList preferences={preferences} />
          {preferences.minPay && salaryPeriod && salaryPeriod !== preferences.minPay.period ? (
            <p className="mt-2 text-xs text-slate-500">
              The minimum is about {formatPay(convertPay(preferences.minPay, salaryPeriod))},
              counting {PAY_ASSUMPTIONS.hoursPerWeek} hours a week and{' '}
              {PAY_ASSUMPTIONS.weeksPerYear} weeks a year.
            </p>
          ) : null}
          {preferences.timeZone && here ? (
            <p className="mt-2 text-xs text-slate-500">
              Working {WORKING_DAY.from}:00 to {WORKING_DAY.to}:00 each, you share{' '}
              {Math.round(overlapHours(here, preferences.timeZone, calendarDate()) * 10) / 10} hours
              a day at this time of year (yours: {formatTimeZone(here)}).
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-slate-500">The candidate gave no answers.</p>
      )}
    </Card>
  )
}

/** Start date and hours in a row of the applicant list. */
export function AvailabilityNote(props: {
  applicant: { availableFrom: string | null; hoursPerWeek: number | null }
  filter: AvailabilityFilter
}) {
  const { availableFrom, hoursPerWeek } = props.applicant
  const open = unanswered(props.applicant, props.filter)
  const known = [
    availableFrom
      ? availableFrom <= calendarDate()
        ? 'can start right away'
        : `can start ${formatCalendarDate(availableFrom)}`
      : null,
    hoursPerWeek ? `${hoursPerWeek} hours a week` : null,
    open.length ? `no answer on ${open.join(' and ')}` : null,
  ].filter(Boolean)
  return known.length ? (
    <span className="block text-xs text-slate-500">{known.join(' · ')}</span>
  ) : null
}

/** The filters above the applicant list, with a word on who is left out. */
export function AvailabilityFilters(props: {
  filter: AvailabilityFilter & { leftOut: number }
  href: (changes: Record<string, string | number | null>) => string
}) {
  const { filter, href } = props

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    router.get(
      href({
        start_by: String(data.get('start_by') ?? ''),
        min_hours: String(data.get('min_hours') ?? ''),
      })
    )
  }

  return (
    <div className="mb-3 space-y-2">
      <form onSubmit={submit} className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
        <label className="flex items-center gap-2">
          Can start by
          <span className="w-40">
            <TextInput name="start_by" type="date" defaultValue={filter.startBy ?? ''} />
          </span>
        </label>
        <label className="flex items-center gap-2">
          Hours per week, at least
          <span className="w-20">
            <TextInput
              name="min_hours"
              type="number"
              {...HOURS_PER_WEEK}
              defaultValue={filter.minHours ?? ''}
            />
          </span>
        </label>
        <Button variant="secondary">Filter</Button>
        {hasAvailabilityFilter(filter) ? (
          <button
            type="button"
            className="text-sm text-brand-700 hover:underline"
            onClick={() => router.get(href({ start_by: null, min_hours: null }))}
          >
            Clear
          </button>
        ) : null}
      </form>
      {hasAvailabilityFilter(filter) ? (
        <p className="text-sm text-slate-600" role="status">
          {filter.leftOut === 1
            ? '1 applicant whose answer does not fit is left out.'
            : `${filter.leftOut} applicants whose answers do not fit are left out.`}{' '}
          The questions are optional: applicants who did not answer are still listed, after those
          who fit.
        </p>
      ) : null}
    </div>
  )
}
