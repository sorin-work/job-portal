import { router, usePage } from '@inertiajs/react'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { MonthField, describedBy, optional, optionalNumber } from '~/components/profile_sections'
import { Alert, Button, Card, Field, Select, TextArea, TextInput, cx } from '~/components/ui'
import type { PageProps } from '~/types'
import { EvidenceText, LinksToTake } from '~/components/profile_sources'
import {
  BASIC_LIMITS,
  type BasicField,
  type CvNote,
  type CvReview,
  type ReviewItem,
} from '@domain/cv_import'
import {
  PROFILE_LIMITS,
  SKILL_LEVELS,
  type ImportSource,
  formatMonth,
  formatPeriod,
  formatSkillDetail,
  formatStudyYears,
  isMonth,
} from '@domain/profile'

const BASIC_LABELS: Record<BasicField, string> = {
  headline: 'Headline',
  location: 'Location',
  summary: 'About you',
}

const NOTES: Record<CvNote, string> = {
  not_in_cv: 'This name is not in your CV like this. The AI model may have got it wrong.',
  incomplete: 'Something is missing here. Fill it in to add this.',
  only_years: 'There are only years for this. Check the months.',
  no_start: 'No start date could be read. Fill it in to add this.',
  no_end:
    'It could not be read when this ended. Without an end it means that you still work there.',
  small_part: 'Only a small part of your code, so it is not ticked.',
}

/** The page, which also takes the answer, and what differs in its words. */
const SOURCES: Record<
  ImportSource,
  { url: string; intro: string; nothingNew: string; kept: string }
> = {
  cv: {
    url: '/profile/cv-import',
    intro: 'This is what the AI model found in your CV.',
    nothingNew: 'Your profile already has everything that was found in your CV.',
    kept: 'Unsaved suggestions are deleted after a week, and when you replace or remove your CV.',
  },
  github: {
    url: '/profile/github',
    intro: 'This is what your public repositories suggest.',
    nothingNew: 'Your profile already has everything that was found at GitHub.',
    kept: 'Unsaved suggestions are deleted after a week.',
  },
  linkedin: {
    url: '/profile/linkedin',
    intro: 'This is what was in your file from LinkedIn.',
    nothingNew: 'Your profile already has everything that was found in your file from LinkedIn.',
    kept: 'The file is gone already. Unsaved suggestions are deleted after a week.',
  },
}

/** What is in the inputs. Only text, as inputs have it. */
type Draft = {
  key: string
  ticked: boolean
  replaces: number | null
  values: Record<string, string>
}
type List = 'skills' | 'experiences' | 'educations'
type Errors = Record<string, string>

function toDraft<Values extends object>(item: ReviewItem<Values, { id: number }>): Draft {
  const values = Object.entries(item.values).map(([key, value]) => [key, String(value ?? '')])
  return {
    key: item.key,
    ticked: item.ticked,
    replaces: item.current?.id ?? null,
    values: Object.fromEntries(values),
  }
}

const NUMBERS = ['level', 'years', 'startYear', 'endYear']
function toPayload(drafts: Draft[]) {
  return drafts
    .filter((draft) => draft.ticked)
    .map(({ key, replaces, values }) => ({
      key,
      replaces: replaces ?? undefined,
      values: Object.fromEntries(
        Object.entries(values).map(([name, value]) => [
          name,
          NUMBERS.includes(name) ? optionalNumber(value) : optional(value),
        ])
      ),
    }))
}

function Tick(props: {
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
  className?: string
}) {
  return (
    <label className={cx('flex items-start gap-3 text-sm', props.className)}>
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      <span className="min-w-0 break-words">{props.children}</span>
    </label>
  )
}

function Badge({ changes }: { changes: boolean }) {
  return (
    <span
      className={cx(
        'ml-2 inline-block rounded px-1.5 py-0.5 text-xs font-medium',
        changes ? 'bg-amber-100 text-amber-900' : 'bg-green-100 text-green-900'
      )}
    >
      {changes ? 'Changes your entry' : 'New'}
    </span>
  )
}

/** An error that belongs to the whole entry. */
function EntryError({ message }: { message?: string }) {
  return message ? <p className="text-sm text-red-700">{message}</p> : null
}

/** "Start: Mar 2022 instead of Nov 2022", for each value that would change. */
function Differences<Values extends object>(props: {
  item: ReviewItem<Values, Values & { id: number }>
  labels: Partial<Record<keyof Values, string>>
}) {
  const { current, values } = props.item
  if (!current) return null
  const show = (value: unknown) =>
    typeof value === 'string' && isMonth(value) ? formatMonth(value) : String(value ?? '')
  const keys = (Object.keys(props.labels) as Array<keyof Values>).filter(
    (key) => String(values[key] ?? '') !== String(current[key] ?? '')
  )
  return (
    <ul className="space-y-1 text-sm text-slate-700">
      {keys.map((key) => (
        <li key={String(key)} className="break-words">
          {props.labels[key]}:{' '}
          <strong className="font-medium">{show(values[key]) || 'none'}</strong>
          {current[key] ? (
            <> instead of {show(current[key])}</>
          ) : key === 'endMonth' ? (
            ' instead of still working there'
          ) : (
            ', empty on your profile'
          )}
        </li>
      ))}
    </ul>
  )
}

export default function CvReviewForm(props: {
  id: number
  review: CvReview
  cut?: boolean
  source?: ImportSource
}) {
  const { review } = props
  const source = SOURCES[props.source ?? 'cv']
  // Not there at all after a partial reload, which is how the waiting ends.
  const errors: Errors = usePage<PageProps>().props.errors ?? {}
  const [busy, setBusy] = useState(false)
  const [basics, setBasics] = useState(() =>
    review.basics.map(({ field, value, ticked }) => ({ field, value, ticked }))
  )
  const [lists, setLists] = useState<Record<List, Draft[]>>(() => ({
    skills: review.skills.map(toDraft),
    experiences: review.experiences.map(toDraft),
    educations: review.educations.map(toDraft),
  }))
  const [links, setLinks] = useState<string[]>([])
  const form = useRef<HTMLFormElement>(null)
  const failed = Object.keys(errors).length > 0

  useEffect(() => {
    if (failed) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [errors, failed])

  const change = (list: List, key: string, next: Partial<Draft>) =>
    setLists((all) => ({
      ...all,
      [list]: all[list].map((draft) => (draft.key === key ? { ...draft, ...next } : draft)),
    }))
  /** Typing in an entry says that it is wanted. */
  const edit = (list: List, draft: Draft) => (name: string, value: string) =>
    change(list, draft.key, { ticked: true, values: { ...draft.values, [name]: value } })
  const changeBasic = (field: BasicField, next: { value?: string; ticked: boolean }) =>
    setBasics((all) => all.map((item) => (item.field === field ? { ...item, ...next } : item)))

  const chosen =
    basics.filter((item) => item.ticked).length +
    Object.values(lists).flatMap((drafts) => drafts.filter((draft) => draft.ticked)).length +
    links.length
  const nothing =
    review.basics.length +
      review.skills.length +
      review.experiences.length +
      review.educations.length +
      review.links.length ===
    0

  function submit(event: FormEvent) {
    event.preventDefault()
    router.put(
      source.url,
      {
        id: props.id,
        basics: Object.fromEntries(
          basics
            .filter((item) => item.ticked && item.value.trim())
            .map(({ field, value }) => [field, value])
        ),
        skills: toPayload(lists.skills),
        experiences: toPayload(lists.experiences),
        educations: toPayload(lists.educations),
        links,
      },
      {
        preserveState: true,
        preserveScroll: 'errors',
        onStart: () => setBusy(true),
        onFinish: () => setBusy(false),
      }
    )
  }

  const discard = () =>
    router.delete(source.url, {
      onStart: () => setBusy(true),
      onFinish: () => setBusy(false),
    })

  const remarks = (
    <>
      {props.cut ? <p>Your CV is very long. Only its first part was read.</p> : null}
      {review.remarks.map((remark) => (
        <p key={remark} className="break-words">
          {remark}
        </p>
      ))}
      {review.known.length > 0 ? (
        <p className="break-words">On your profile already: {review.known.join(', ')}.</p>
      ) : null}
      {review.invented > 0 ? (
        <p>
          {review.invented === 1
            ? 'The AI model also named something that is not in your CV. It is left out.'
            : `The AI model also named ${review.invented} things that are not in your CV. They are left out.`}
        </p>
      ) : null}
    </>
  )

  if (nothing) {
    return (
      <Card className="space-y-3 text-sm text-slate-700">
        <p className="font-medium text-slate-900">{source.nothingNew}</p>
        {remarks}
        <Button type="button" onClick={discard} disabled={busy}>
          Done
        </Button>
      </Card>
    )
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-6" noValidate>
      {failed ? (
        <Alert kind="error">
          Nothing is saved yet. Correct the marked entries or untick them, then save again.
        </Alert>
      ) : (
        <Alert kind="info">
          {source.intro} Nothing is saved until you say so. What would replace something on your
          profile is not ticked.
        </Alert>
      )}
      <div className="space-y-1 text-sm text-slate-700">{remarks}</div>

      {review.links.length > 0 ? (
        <LinksToTake links={review.links} ticked={links} error={errors.links} onChange={setLinks} />
      ) : null}

      {review.basics.length > 0 ? (
        <Card className="space-y-5">
          <h2 className="text-lg font-semibold">Basics</h2>
          {review.basics.map(({ field, current }) => {
            const item = basics.find((basic) => basic.field === field)!
            const error = errors[`basics.${field}`]
            const input = {
              'name': `basics-${field}`,
              'id': `basics-${field}`,
              'aria-label': BASIC_LABELS[field],
              'maxLength': BASIC_LIMITS[field],
              'value': item.value,
              ...describedBy(`basics-${field}`, error),
            }
            const set = (value: string) => changeBasic(field, { value, ticked: true })
            return (
              <div key={field} className="space-y-2">
                <Tick checked={item.ticked} onChange={(ticked) => changeBasic(field, { ticked })}>
                  <span className="font-medium text-slate-900">{BASIC_LABELS[field]}</span>
                  <Badge changes={!!current} />
                </Tick>
                <div className="space-y-1 pl-7">
                  {field === 'summary' ? (
                    <TextArea {...input} rows={4} onChange={(e) => set(e.target.value)} />
                  ) : (
                    <TextInput {...input} onChange={(e) => set(e.target.value)} />
                  )}
                  {error ? (
                    <p id={`basics-${field}-error`} className="text-sm text-red-700">
                      {error}
                    </p>
                  ) : null}
                  {current ? (
                    <p className="text-sm break-words whitespace-pre-line text-slate-600">
                      Now on your profile: {current}
                    </p>
                  ) : null}
                </div>
              </div>
            )
          })}
        </Card>
      ) : null}

      {review.skills.length > 0 ? (
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Skills</h2>
          <ul className="divide-y divide-slate-100">
            {review.skills.map((item, index) => {
              const draft = lists.skills[index]
              return (
                <li key={item.key} className="py-3">
                  <SkillRow
                    item={item}
                    draft={draft}
                    errors={errors}
                    onTick={(ticked) => change('skills', item.key, { ticked })}
                    onEdit={edit('skills', draft)}
                  />
                </li>
              )
            })}
          </ul>
        </Card>
      ) : null}

      {review.experiences.length > 0 ? (
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Experience</h2>
          <ul className="divide-y divide-slate-100">
            {review.experiences.map((item, index) => {
              const draft = lists.experiences[index]
              const { title, company, startMonth, endMonth, location, description } = draft.values
              const complete =
                !!title && !!company && isMonth(startMonth) && (!endMonth || isMonth(endMonth))
              const set = edit('experiences', draft)
              const text = textInputs(draft, errors, set)
              return (
                <li key={item.key} className="py-4">
                  <Entry
                    name={[title, company].filter(Boolean).join(' at ') || 'Job'}
                    item={item}
                    draft={draft}
                    errors={errors}
                    complete={complete}
                    onTick={(ticked) => change('experiences', item.key, { ticked })}
                    view={() =>
                      item.current ? (
                        <Differences
                          item={{
                            ...item,
                            values: { ...item.values, ...blankToNull(draft.values) },
                          }}
                          labels={{
                            title: 'Job title',
                            company: 'Company',
                            location: 'Location',
                            startMonth: 'Start',
                            endMonth: 'End',
                            description: 'What you did',
                          }}
                        />
                      ) : (
                        <Details
                          lines={[
                            formatPeriod({ startMonth, endMonth: endMonth || null }),
                            location,
                          ]}
                          text={description}
                        />
                      )
                    }
                  >
                    <div className="grid gap-4 md:grid-cols-2">
                      {text('title', 'Job title', PROFILE_LIMITS.shortText)}
                      {text('company', 'Company', PROFILE_LIMITS.shortText)}
                      <MonthField
                        label="Start"
                        name={`${item.key}-startMonth`}
                        value={startMonth}
                        error={errors[`${item.key}.startMonth`]}
                        onChange={(value) => set('startMonth', value)}
                      />
                      <MonthField
                        label="End"
                        name={`${item.key}-endMonth`}
                        value={endMonth}
                        error={errors[`${item.key}.endMonth`]}
                        hint="Leave empty if you still work there."
                        onChange={(value) => set('endMonth', value)}
                      />
                    </div>
                    {text('location', 'Location (optional)', PROFILE_LIMITS.shortText)}
                    <Field
                      label="What you did (optional)"
                      name={`${item.key}-description`}
                      error={errors[`${item.key}.description`]}
                    >
                      <TextArea
                        name={`${item.key}-description`}
                        rows={4}
                        maxLength={PROFILE_LIMITS.description}
                        value={description}
                        onChange={(e) => set('description', e.target.value)}
                        {...describedBy(
                          `${item.key}-description`,
                          errors[`${item.key}.description`]
                        )}
                      />
                    </Field>
                  </Entry>
                </li>
              )
            })}
          </ul>
        </Card>
      ) : null}

      {review.educations.length > 0 ? (
        <Card>
          <h2 className="mb-1 text-lg font-semibold">Education</h2>
          <ul className="divide-y divide-slate-100">
            {review.educations.map((item, index) => {
              const draft = lists.educations[index]
              const { school, degree, field, startYear, endYear } = draft.values
              const set = edit('educations', draft)
              const text = textInputs(draft, errors, set)
              return (
                <li key={item.key} className="py-4">
                  <Entry
                    name={school || 'Education'}
                    item={item}
                    draft={draft}
                    errors={errors}
                    complete={!!school}
                    onTick={(ticked) => change('educations', item.key, { ticked })}
                    view={() =>
                      item.current ? (
                        <Differences
                          item={{
                            ...item,
                            values: { ...item.values, ...blankToNull(draft.values) },
                          }}
                          labels={{
                            school: 'School or university',
                            degree: 'Degree',
                            field: 'Field of study',
                            startYear: 'First year',
                            endYear: 'Last year',
                          }}
                        />
                      ) : (
                        <Details
                          lines={[
                            [degree, field].filter(Boolean).join(', '),
                            formatStudyYears({
                              startYear: Number(startYear) || null,
                              endYear: Number(endYear) || null,
                            }),
                          ]}
                        />
                      )
                    }
                  >
                    {text('school', 'School or university', PROFILE_LIMITS.school)}
                    <div className="grid gap-4 md:grid-cols-2">
                      {text('degree', 'Degree (optional)', PROFILE_LIMITS.shortText)}
                      {text('field', 'Field of study (optional)', PROFILE_LIMITS.shortText)}
                      {text('startYear', 'First year (optional)', 4)}
                      {text('endYear', 'Last year, or expected (optional)', 4)}
                    </div>
                  </Entry>
                </li>
              )
            })}
          </ul>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy || chosen === 0}>
          {chosen === 0 ? 'Nothing ticked' : `Save ${chosen} to my profile`}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            if (confirm('Throw these suggestions away?')) discard()
          }}
        >
          Throw them away
        </Button>
      </div>
      <p className="text-xs text-slate-500">{source.kept}</p>
    </form>
  )
}

/** What a new entry says, below its name. */
function Details({ lines, text }: { lines: string[]; text?: string }) {
  return (
    <div className="text-sm text-slate-600">
      {lines.filter(Boolean).map((line) => (
        <p key={line} className="break-words">
          {line}
        </p>
      ))}
      {text ? <p className="mt-1 break-words whitespace-pre-line text-slate-800">{text}</p> : null}
    </div>
  )
}

const blankToNull = (values: Record<string, string>) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value || null]))

/** A labelled input for one value of an entry. */
function textInputs(draft: Draft, errors: Errors, set: (name: string, value: string) => void) {
  return (name: string, label: string, max: number) => {
    const id = `${draft.key}-${name}`
    const error = errors[`${draft.key}.${name}`]
    return (
      <Field label={label} name={id} error={error}>
        <TextInput
          name={id}
          maxLength={max}
          inputMode={/year/i.test(name) ? 'numeric' : undefined}
          value={draft.values[name]}
          onChange={(e) => set(name, e.target.value)}
          {...describedBy(id, error)}
        />
      </Field>
    )
  }
}

function SkillRow(props: {
  item: CvReview['skills'][number]
  draft: Draft
  errors: Errors
  onTick: (ticked: boolean) => void
  onEdit: (name: string, value: string) => void
}) {
  const { item, draft, errors } = props
  const { key, current } = item
  const text = (name: string) => `${key}-${name}`
  const problem = ['name', 'level', 'years'].map((name) => errors[`${key}.${name}`]).find(Boolean)
  const invalid = (name: string) =>
    errors[`${key}.${name}`] ? { 'aria-invalid': true, 'aria-describedby': `${key}-error` } : {}
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <input
          type="checkbox"
          className="h-4 w-4 shrink-0"
          aria-label={`Take ${draft.values.name}`}
          checked={draft.ticked}
          onChange={(e) => props.onTick(e.target.checked)}
        />
        <div className="min-w-40 flex-1">
          <TextInput
            name={text('name')}
            aria-label="Skill"
            maxLength={PROFILE_LIMITS.skillName}
            value={draft.values.name}
            onChange={(e) => props.onEdit('name', e.target.value)}
            {...invalid('name')}
          />
        </div>
        <Select
          name={text('level')}
          aria-label={`Level of ${draft.values.name}`}
          className="max-w-36"
          value={draft.values.level}
          onChange={(e) => props.onEdit('level', e.target.value)}
          {...invalid('level')}
        >
          <option value="">Level</option>
          {Object.entries(SKILL_LEVELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
        <TextInput
          name={text('years')}
          aria-label={`Years of ${draft.values.name}`}
          placeholder="Years"
          inputMode="numeric"
          className="max-w-20"
          value={draft.values.years}
          onChange={(e) => props.onEdit('years', e.target.value)}
          {...invalid('years')}
        />
        <Badge changes={!!current} />
      </div>
      {current ? (
        <p className="pl-7 text-sm text-slate-600">
          Now on your profile: {current.name}
          {formatSkillDetail(current) ? `, ${formatSkillDetail(current)}` : ''}
        </p>
      ) : null}
      {item.evidence ? <EvidenceText evidence={item.evidence} /> : null}
      {item.notes.map((note) => (
        <p key={note} className="pl-7 text-sm text-amber-800">
          {NOTES[note]}
        </p>
      ))}
      {problem ? (
        <p id={`${key}-error`} className="pl-7 text-sm text-red-700">
          {problem}
        </p>
      ) : null}
      <EntryError message={errors[key]} />
    </div>
  )
}

/** A job or a course: a tick, what it says, and its form behind a button. */
function Entry(props: {
  name: string
  item: { key: string; current: unknown; notes: CvNote[] }
  draft: Draft
  errors: Errors
  /** Has what an entry needs, so it can be shown without its form. */
  complete: boolean
  /** Only called for a complete one: there is no period without a start. */
  view: () => ReactNode
  children: ReactNode
  onTick: (ticked: boolean) => void
}) {
  const { item, errors } = props
  const [open, setOpen] = useState(!props.complete)
  const id = useId()
  const wrong = Object.keys(errors).some((key) => key.startsWith(`${item.key}.`))
  const showForm = open || wrong || !props.complete
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <Tick checked={props.draft.ticked} onChange={props.onTick}>
          <span className="font-medium text-slate-900">{props.name}</span>
          <Badge changes={!!item.current} />
        </Tick>
        {props.complete && !wrong ? (
          <button
            type="button"
            className="shrink-0 text-sm text-brand-700 hover:underline"
            aria-expanded={open}
            aria-controls={id}
            aria-label={`${open ? 'Close' : 'Edit'} ${props.name}`}
            onClick={() => setOpen(!open)}
          >
            {open ? 'Close' : 'Edit'}
          </button>
        ) : null}
      </div>
      <div id={id} className="space-y-3 pl-7">
        {item.notes.map((note) => (
          <p key={note} className="text-sm text-amber-800">
            {NOTES[note]}
          </p>
        ))}
        <EntryError message={errors[item.key]} />
        {showForm ? (
          <div className="space-y-4 rounded-md bg-slate-50 p-4">{props.children}</div>
        ) : (
          props.view()
        )}
      </div>
    </div>
  )
}
