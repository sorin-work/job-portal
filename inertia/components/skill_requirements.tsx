import { Select, TextInput } from '~/components/ui'
import { MIN_YEARS, type JobSkill } from '@domain/matching'
import { tagSlug } from '@domain/slug'

/** By the tag's slug. Kept for tags that are typed away, in case they return. */
export type Requirements = Record<string, { required: boolean; minYears: string }>

const UNMARKED = { required: false, minYears: '' }

export function toRequirements(skills: JobSkill[]): Requirements {
  return Object.fromEntries(
    skills.map(({ slug, required, minYears }) => [
      slug,
      { required, minYears: minYears?.toString() ?? '' },
    ])
  )
}

/** The tags in the text field, each once. */
function tagsIn(text: string) {
  const bySlug = new Map<string, string>()
  for (const part of text.split(',')) {
    const name = part.trim()
    if (name && !bySlug.has(tagSlug(name))) bySlug.set(tagSlug(name), name)
  }
  return [...bySlug].map(([slug, name]) => ({ slug, name }))
}

/** What the form sends: one entry for each tag in the text field. */
export function requirementsToSend(tags: string, value: Requirements) {
  return tagsIn(tags).map(({ slug, name }) => {
    const { required, minYears } = value[slug] ?? UNMARKED
    return { tag: name, required, minYears: minYears === '' ? undefined : Number(minYears) }
  })
}

/**
 * A row for each tag of an advert or a project: must it be, and for how many
 * years. The rows follow the text field with the tags, whoever fills it in.
 */
export default function SkillRequirements(props: {
  tags: string
  value: Requirements
  onChange: (value: Requirements) => void
  errors: Record<string, string>
  /** What asks for them, in the heading. */
  of?: string
}) {
  const tags = tagsIn(props.tags)
  if (!tags.length) return null
  const set = (slug: string, patch: Partial<Requirements[string]>) =>
    props.onChange({ ...props.value, [slug]: { ...(props.value[slug] ?? UNMARKED), ...patch } })

  return (
    <fieldset className="rounded-md border border-slate-200 p-3">
      <legend className="px-1 text-sm font-medium text-slate-700">
        What the {props.of ?? 'advert'} asks for
      </legend>
      <p className="mb-2 text-xs text-slate-500">
        Applicants can be sorted by how well they fit. Nothing is required until you say so; the
        years are optional.
      </p>
      <ul className="space-y-2">
        {tags.map(({ slug, name }, index) => {
          const { required, minYears } = props.value[slug] ?? UNMARKED
          const error = props.errors[`requirements.${index}.minYears`]
          return (
            <li key={slug} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="min-w-32 flex-1 font-medium break-all">{name}</span>
              <Select
                name={`requirement-${slug}`}
                aria-label={`How much ${name} matters`}
                className="max-w-40"
                value={required ? 'required' : 'nice'}
                onChange={(e) => set(slug, { required: e.target.value === 'required' })}
              >
                <option value="nice">Nice to have</option>
                <option value="required">Required</option>
              </Select>
              <label className="flex items-center gap-2 text-slate-600">
                At least
                <TextInput
                  name={`years-${slug}`}
                  aria-label={`Minimum years of ${name}`}
                  aria-describedby={error ? `years-${slug}-error` : undefined}
                  className="max-w-20"
                  type="number"
                  min={MIN_YEARS.min}
                  max={MIN_YEARS.max}
                  value={minYears}
                  onChange={(e) => set(slug, { minYears: e.target.value })}
                />
                years
              </label>
              {error ? (
                <p id={`years-${slug}-error`} className="w-full text-red-700">
                  Give whole years from {MIN_YEARS.min} to {MIN_YEARS.max}, or leave it empty.
                </p>
              ) : null}
            </li>
          )
        })}
      </ul>
    </fieldset>
  )
}
