import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { ClientField } from '~/components/house'
import SkillRequirements, {
  requirementsToSend,
  toRequirements,
} from '~/components/skill_requirements'
import { Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import { splitTags } from '@domain/advert_form'
import type { JobSkill } from '@domain/matching'
import { PROJECT_LIMITS, type Period } from '@domain/projects'

type Advert = { id: number; title: string; status: string }

type Props = {
  project:
    | (Period & {
        id: number
        title: string
        description: string
        client: string | null
        places: number
        skills: JobSkill[]
        adverts: number[]
      })
    | null
  isHouse: boolean
  adverts: Advert[]
}

export default function ProjectForm({ project, isHouse, adverts }: Props) {
  const form = useForm({
    title: project?.title ?? '',
    description: project?.description ?? '',
    client: project?.client ?? '',
    places: project?.places.toString() ?? '',
    startsOn: project?.startsOn ?? '',
    endsOn: project?.endsOn ?? '',
    tags: (project?.skills ?? []).map((skill) => skill.name).join(', '),
    requirements: toRequirements(project?.skills ?? []),
    adverts: project?.adverts ?? ([] as number[]),
  })
  const { data, errors, setData } = form
  const wrongAdverts = Object.entries(errors).find(([field]) => field.startsWith('adverts'))?.[1]

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((values) => ({
      ...values,
      client: isHouse ? values.client || undefined : undefined,
      places: Number(values.places),
      endsOn: values.endsOn || undefined,
      tags: splitTags(values.tags),
      requirements: requirementsToSend(values.tags, values.requirements),
    }))
    if (project) form.put(`/employer/projects/${project.id}`)
    else form.post('/employer/projects')
  }

  return (
    <AppLayout title={project ? `Edit ${project.title}` : 'New project'}>
      <Link
        href={project ? `/employer/projects/${project.id}` : '/employer/projects'}
        className="text-sm text-brand-700 hover:underline"
      >
        {project ? 'Back to the project' : 'Projects'}
      </Link>
      <h1 className="mb-6 text-2xl font-semibold break-words">
        {project ? project.title : 'New project'}
      </h1>
      <form onSubmit={submit} className="space-y-6">
        <Card className="space-y-4">
          <Field label="Title" name="title" error={errors.title}>
            <TextInput
              name="title"
              maxLength={140}
              value={data.title}
              onChange={(e) => setData('title', e.target.value)}
              required
            />
          </Field>
          {isHouse ? (
            <ClientField
              value={data.client}
              onChange={(client) => setData('client', client)}
              error={errors.client}
            />
          ) : null}
          <Field
            label="Description"
            name="description"
            error={errors.description}
            hint="Whoever is offered a place reads this before they answer: what there is to do, for how many hours, where, and what you pay."
          >
            <TextArea
              name="description"
              rows={8}
              maxLength={PROJECT_LIMITS.description}
              value={data.description}
              onChange={(e) => setData('description', e.target.value)}
              required
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Number of places" name="places" error={errors.places}>
              <TextInput
                name="places"
                type="number"
                min={1}
                max={PROJECT_LIMITS.places}
                value={data.places}
                onChange={(e) => setData('places', e.target.value)}
                required
              />
            </Field>
            <Field label="First day" name="startsOn" error={errors.startsOn}>
              <TextInput
                name="startsOn"
                type="date"
                value={data.startsOn}
                onChange={(e) => setData('startsOn', e.target.value)}
                required
              />
            </Field>
            <Field
              label="Last day (optional)"
              name="endsOn"
              error={errors.endsOn}
              hint="Empty if there is no end yet."
            >
              <TextInput
                name="endsOn"
                type="date"
                min={data.startsOn || undefined}
                value={data.endsOn}
                onChange={(e) => setData('endsOn', e.target.value)}
              />
            </Field>
          </div>
          {project ? (
            <p className="text-xs text-slate-500">
              If you change the dates, everybody who said yes or has an offer gets an email.
            </p>
          ) : null}
        </Card>

        <Card className="space-y-4">
          <Field
            label="Skills"
            name="tags"
            error={errors.tags}
            hint={`Up to ${PROJECT_LIMITS.skills}, separated by commas. People are compared with them as with an advert.`}
          >
            <TextInput
              name="tags"
              value={data.tags}
              onChange={(e) => setData('tags', e.target.value)}
            />
          </Field>
          <SkillRequirements
            of="project"
            tags={data.tags}
            value={data.requirements}
            onChange={(requirements) => setData('requirements', requirements)}
            errors={errors}
          />
        </Card>

        <Card>
          <fieldset>
            <legend className="text-sm font-medium text-slate-700">
              Adverts that feed the project (optional)
            </legend>
            <p className="mt-1 mb-3 text-xs text-slate-500">
              Whoever applied to one of them can be offered a place, also when it is closed.
            </p>
            {adverts.length === 0 ? (
              <p className="text-sm text-slate-600">Your company has no adverts yet.</p>
            ) : (
              <ul className="max-h-72 space-y-2 overflow-y-auto text-sm">
                {adverts.map((advert) => (
                  <li key={advert.id}>
                    <label className="flex items-start gap-2">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={data.adverts.includes(advert.id)}
                        onChange={(e) =>
                          setData(
                            'adverts',
                            e.target.checked
                              ? [...data.adverts, advert.id]
                              : data.adverts.filter((id) => id !== advert.id)
                          )
                        }
                      />
                      <span className="break-words">
                        {advert.title} <span className="text-slate-500">({advert.status})</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {wrongAdverts ? <p className="mt-2 text-sm text-red-700">{wrongAdverts}</p> : null}
          </fieldset>
        </Card>
        <Button disabled={form.processing}>{project ? 'Save' : 'Create project'}</Button>
      </form>
    </AppLayout>
  )
}
