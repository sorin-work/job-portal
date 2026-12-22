import { router, useForm } from '@inertiajs/react'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Button, Card, Field, Select, TextArea, TextInput } from '~/components/ui'
import { EducationText, ExperienceText } from '~/components/profile_copy'
import TestPassed from '~/components/skill_test_badge'
import { tagSlug } from '@domain/slug'
import {
  MONTH_NAMES,
  PROFILE_LIMITS,
  SKILL_LEVELS,
  formatDuration,
  formatSkillDetail,
  totalExperienceMonths,
  type ProfileEducation,
  type ProfileExperience,
  type ProfileSkill,
  type StructuredProfile,
} from '@domain/profile'

/** An empty field is left out, and a number is sent as one when it is one. */
export const optional = (value: string) => value.trim() || undefined
export const optionalNumber = (value: string) => {
  if (!value.trim()) return undefined
  return Number.isNaN(Number(value)) ? value : Number(value)
}

/** Points a screen reader from the input to its error. */
export const describedBy = (name: string, error?: string) =>
  error ? { 'aria-invalid': true, 'aria-describedby': `${name}-error` } : {}

/**
 * A list of entries with an inline form for each and one for a new entry.
 * When a form closes, the button that opened it gets the focus back.
 */
function Section<T extends { id: number }>(props: {
  title: string
  note?: ReactNode
  empty: string
  addLabel: string
  url: string
  items: T[]
  limit: number
  nameOf: (item: T) => string
  view: (item: T) => ReactNode
  form: (item: T | null, close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState<Array<number | 'new'>>([])
  const [closed, setClosed] = useState<number | 'new' | null>(null)
  const show = (key: number | 'new') => setOpen((keys) => [...keys, key])
  const close = (key: number | 'new') => {
    setOpen((keys) => keys.filter((other) => other !== key))
    setClosed(key)
  }

  return (
    <Card className="mt-6">
      <h2 className="text-lg font-semibold">{props.title}</h2>
      {props.note ? <p className="text-sm text-slate-600">{props.note}</p> : null}
      {props.items.length > 0 ? (
        <ul className="mt-3 divide-y divide-slate-100">
          {props.items.map((item) => (
            <li key={item.id} className="py-3">
              {open.includes(item.id) ? (
                props.form(item, () => close(item.id))
              ) : (
                <div className="flex items-start justify-between gap-4">
                  {props.view(item)}
                  <div className="flex shrink-0 gap-3 text-sm">
                    <button
                      type="button"
                      autoFocus={closed === item.id}
                      aria-label={`Edit ${props.nameOf(item)}`}
                      className="text-brand-700 hover:underline"
                      onClick={() => show(item.id)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${props.nameOf(item)}`}
                      className="text-red-700 hover:underline"
                      onClick={() => {
                        if (confirm(`Remove ${props.nameOf(item)} from your profile?`))
                          router.delete(`${props.url}/${item.id}`, { preserveScroll: true })
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-600">{props.empty}</p>
      )}
      <div className="mt-3">
        {open.includes('new') ? (
          props.form(null, () => close('new'))
        ) : props.items.length >= props.limit ? (
          <p className="text-sm text-slate-600">
            That is the most a profile holds. Remove one to add another.
          </p>
        ) : (
          <Button
            type="button"
            variant="secondary"
            autoFocus={closed === 'new'}
            onClick={() => show('new')}
          >
            {props.addLabel}
          </Button>
        )}
      </div>
    </Card>
  )
}

function FormButtons(props: { processing: boolean; label: string; onClose: () => void }) {
  return (
    <div className="flex gap-3">
      <Button disabled={props.processing}>{props.label}</Button>
      <Button type="button" variant="secondary" onClick={props.onClose}>
        Close
      </Button>
    </div>
  )
}

const formClass = 'space-y-4 rounded-md bg-slate-50 p-4'

function SkillForm(props: { skill: ProfileSkill | null; onClose: () => void }) {
  const { skill } = props
  const prefix = `skill-${skill?.id ?? 'new'}`
  const nameRef = useRef<HTMLDivElement>(null)
  const form = useForm({
    name: skill?.name ?? '',
    level: skill?.level?.toString() ?? '',
    years: skill?.years?.toString() ?? '',
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      name: data.name,
      level: optionalNumber(data.level),
      years: optionalNumber(data.years),
    }))
    if (skill) {
      form.put(`/profile/skills/${skill.id}`, { preserveScroll: true, onSuccess: props.onClose })
      return
    }
    // The form stays open: skills are usually added several at a time.
    form.post('/profile/skills', {
      preserveScroll: true,
      onSuccess: () => {
        form.reset()
        nameRef.current?.querySelector('input')?.focus()
      },
    })
  }

  return (
    <form onSubmit={submit} className={formClass}>
      <div className="grid gap-4 md:grid-cols-3" ref={nameRef}>
        <Field label="Skill" name={`${prefix}-name`} error={form.errors.name}>
          <TextInput
            name={`${prefix}-name`}
            list="skill-suggestions"
            autoComplete="off"
            autoFocus
            maxLength={PROFILE_LIMITS.skillName}
            value={form.data.name}
            onChange={(e) => form.setData('name', e.target.value)}
            required
            {...describedBy(`${prefix}-name`, form.errors.name)}
          />
        </Field>
        <Field label="Level (optional)" name={`${prefix}-level`} error={form.errors.level}>
          <Select
            name={`${prefix}-level`}
            value={form.data.level}
            onChange={(e) => form.setData('level', e.target.value)}
            {...describedBy(`${prefix}-level`, form.errors.level)}
          >
            <option value="">Not said</option>
            {Object.entries(SKILL_LEVELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Years (optional)" name={`${prefix}-years`} error={form.errors.years}>
          <TextInput
            name={`${prefix}-years`}
            inputMode="numeric"
            value={form.data.years}
            onChange={(e) => form.setData('years', e.target.value)}
            {...describedBy(`${prefix}-years`, form.errors.years)}
          />
        </Field>
      </div>
      <FormButtons
        processing={form.processing}
        label={skill ? 'Save skill' : 'Add skill'}
        onClose={props.onClose}
      />
    </form>
  )
}

/**
 * A month list and a year. Browsers disagree on <input type="month">, and
 * some show a bare text field for it.
 */
export function MonthField(props: {
  label: string
  name: string
  value: string
  hint?: string
  error?: string
  onChange: (value: string) => void
}) {
  const [year = '', month = ''] = props.value.split('-')
  const set = (nextYear: string, nextMonth: string) =>
    props.onChange(nextYear || nextMonth ? `${nextYear}-${nextMonth}` : '')
  const described = describedBy(props.name, props.error)

  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium text-slate-700">{props.label}</legend>
      <div className="flex gap-2">
        <Select
          name={`${props.name}-month`}
          aria-label={`${props.label}: month`}
          value={month}
          onChange={(e) => set(year, e.target.value)}
          {...described}
        >
          <option value="">Month</option>
          {MONTH_NAMES.map((label, index) => (
            <option key={label} value={String(index + 1).padStart(2, '0')}>
              {label}
            </option>
          ))}
        </Select>
        <TextInput
          name={`${props.name}-year`}
          aria-label={`${props.label}: year`}
          placeholder="Year"
          inputMode="numeric"
          maxLength={4}
          className="max-w-24"
          value={year}
          onChange={(e) => set(e.target.value.replace(/\D/g, ''), month)}
          {...described}
        />
      </div>
      {props.error ? (
        <p id={`${props.name}-error`} className="text-sm text-red-700">
          {props.error}
        </p>
      ) : props.hint ? (
        <p className="text-xs text-slate-500">{props.hint}</p>
      ) : null}
    </fieldset>
  )
}

function ExperienceForm(props: { job: ProfileExperience | null; onClose: () => void }) {
  const { job } = props
  const prefix = `job-${job?.id ?? 'new'}`
  const form = useForm({
    title: job?.title ?? '',
    company: job?.company ?? '',
    location: job?.location ?? '',
    startMonth: job?.startMonth ?? '',
    endMonth: job?.endMonth ?? '',
    description: job?.description ?? '',
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      title: data.title,
      company: data.company,
      location: optional(data.location),
      startMonth: optional(data.startMonth),
      endMonth: optional(data.endMonth),
      description: optional(data.description),
    }))
    const options = { preserveScroll: true, onSuccess: props.onClose }
    if (job) form.put(`/profile/experience/${job.id}`, options)
    else form.post('/profile/experience', options)
  }

  return (
    <form onSubmit={submit} className={formClass}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Job title" name={`${prefix}-title`} error={form.errors.title}>
          <TextInput
            name={`${prefix}-title`}
            autoFocus
            maxLength={PROFILE_LIMITS.shortText}
            value={form.data.title}
            onChange={(e) => form.setData('title', e.target.value)}
            required
            {...describedBy(`${prefix}-title`, form.errors.title)}
          />
        </Field>
        <Field label="Company" name={`${prefix}-company`} error={form.errors.company}>
          <TextInput
            name={`${prefix}-company`}
            maxLength={PROFILE_LIMITS.shortText}
            value={form.data.company}
            onChange={(e) => form.setData('company', e.target.value)}
            required
            {...describedBy(`${prefix}-company`, form.errors.company)}
          />
        </Field>
        <MonthField
          label="Start"
          name={`${prefix}-startMonth`}
          value={form.data.startMonth}
          error={form.errors.startMonth}
          onChange={(value) => form.setData('startMonth', value)}
        />
        <MonthField
          label="End"
          name={`${prefix}-endMonth`}
          value={form.data.endMonth}
          error={form.errors.endMonth}
          hint="Leave empty if you still work there."
          onChange={(value) => form.setData('endMonth', value)}
        />
      </div>
      <Field label="Location (optional)" name={`${prefix}-location`} error={form.errors.location}>
        <TextInput
          name={`${prefix}-location`}
          maxLength={PROFILE_LIMITS.shortText}
          value={form.data.location}
          onChange={(e) => form.setData('location', e.target.value)}
          {...describedBy(`${prefix}-location`, form.errors.location)}
        />
      </Field>
      <Field
        label="What you did (optional)"
        name={`${prefix}-description`}
        error={form.errors.description}
      >
        <TextArea
          name={`${prefix}-description`}
          rows={4}
          maxLength={PROFILE_LIMITS.description}
          value={form.data.description}
          onChange={(e) => form.setData('description', e.target.value)}
          {...describedBy(`${prefix}-description`, form.errors.description)}
        />
      </Field>
      <FormButtons
        processing={form.processing}
        label={job ? 'Save job' : 'Add job'}
        onClose={props.onClose}
      />
    </form>
  )
}

function EducationForm(props: { study: ProfileEducation | null; onClose: () => void }) {
  const { study } = props
  const prefix = `study-${study?.id ?? 'new'}`
  const form = useForm({
    school: study?.school ?? '',
    degree: study?.degree ?? '',
    field: study?.field ?? '',
    startYear: study?.startYear?.toString() ?? '',
    endYear: study?.endYear?.toString() ?? '',
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      school: data.school,
      degree: optional(data.degree),
      field: optional(data.field),
      startYear: optionalNumber(data.startYear),
      endYear: optionalNumber(data.endYear),
    }))
    const options = { preserveScroll: true, onSuccess: props.onClose }
    if (study) form.put(`/profile/education/${study.id}`, options)
    else form.post('/profile/education', options)
  }

  const text = (key: keyof typeof form.data, label: string, max: number) => (
    <Field label={label} name={`${prefix}-${key}`} error={form.errors[key]}>
      <TextInput
        name={`${prefix}-${key}`}
        maxLength={max}
        inputMode={key.endsWith('Year') ? 'numeric' : undefined}
        autoFocus={key === 'school'}
        required={key === 'school'}
        value={form.data[key]}
        onChange={(e) => form.setData(key, e.target.value)}
        {...describedBy(`${prefix}-${key}`, form.errors[key])}
      />
    </Field>
  )

  return (
    <form onSubmit={submit} className={formClass}>
      {text('school', 'School or university', PROFILE_LIMITS.school)}
      <div className="grid gap-4 md:grid-cols-2">
        {text('degree', 'Degree (optional)', PROFILE_LIMITS.shortText)}
        {text('field', 'Field of study (optional)', PROFILE_LIMITS.shortText)}
        {text('startYear', 'First year (optional)', 4)}
        {text('endYear', 'Last year, or expected (optional)', 4)}
      </div>
      <FormButtons
        processing={form.processing}
        label={study ? 'Save education' : 'Add education'}
        onClose={props.onClose}
      />
    </form>
  )
}

export default function ProfileSections(props: {
  profile: StructuredProfile
  suggestions: string[]
}) {
  const { skills, experiences, educations } = props.profile
  const known = new Set(skills.map((skill) => skill.slug))

  return (
    <>
      <datalist id="skill-suggestions">
        {props.suggestions
          .filter((name) => !known.has(tagSlug(name)))
          .map((name) => (
            <option key={name} value={name} />
          ))}
      </datalist>
      <Section
        title="Skills"
        empty="No skills yet. Adverts name the ones they look for, so use the common names."
        addLabel="Add skills"
        url="/profile/skills"
        items={skills}
        limit={PROFILE_LIMITS.skills}
        nameOf={(skill) => skill.name}
        view={(skill) => (
          <p className="min-w-0 text-sm break-words">
            <span className="font-medium text-slate-900">{skill.name}</span>{' '}
            <span className="text-slate-600">{formatSkillDetail(skill)}</span>
            <TestPassed when={skill.testPassed} />
          </p>
        )}
        form={(skill, close) => <SkillForm skill={skill} onClose={close} />}
      />
      <Section
        title="Experience"
        note={
          experiences.length > 0
            ? `${formatDuration(totalExperienceMonths(experiences, new Date()))} in total. Jobs at the same time count once.`
            : null
        }
        empty="No jobs yet."
        addLabel="Add a job"
        url="/profile/experience"
        items={experiences}
        limit={PROFILE_LIMITS.experiences}
        nameOf={(job) => `${job.title} at ${job.company}`}
        view={(job) => <ExperienceText job={job} />}
        form={(job, close) => <ExperienceForm job={job} onClose={close} />}
      />
      <Section
        title="Education"
        empty="Nothing here yet."
        addLabel="Add education"
        url="/profile/education"
        items={educations}
        limit={PROFILE_LIMITS.educations}
        nameOf={(study) => study.school}
        view={(study) => <EducationText study={study} />}
        form={(study, close) => <EducationForm study={study} onClose={close} />}
      />
    </>
  )
}
