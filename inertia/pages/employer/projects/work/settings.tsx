import { Link, useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import {
  FEW,
  FEW_AFTER_DAYS,
  FEW_AFTER_PIECES,
  MIN_REVIEWED,
  REVIEWING_IS_WORK,
  SECOND_DEFAULT,
  SHARE_DEFAULT,
  WORK_LIMITS,
  type Criterion,
} from '@domain/work_checks'

type Choice = { id: number; name: string; chosen: boolean }

type Props = {
  project: { id: number; title: string }
  check: { criteria: Criterion[]; share: number; secondShare: number } | null
  people: Choice[]
  colleagues: Choice[]
}

const chosenOf = (choices: Choice[]) => choices.filter(({ chosen }) => chosen).map(({ id }) => id)

function Choices(props: {
  legend: string
  hint: string
  empty: string
  choices: Choice[]
  value: number[]
  onChange: (value: number[]) => void
}) {
  const { choices, value } = props
  return (
    <fieldset className="text-sm">
      <legend className="font-medium text-slate-700">{props.legend}</legend>
      <p className="mb-2 text-xs text-slate-500">{props.hint}</p>
      {choices.length === 0 ? <p className="text-slate-600">{props.empty}</p> : null}
      <div className="space-y-1">
        {choices.map(({ id, name }) => (
          <label key={id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={value.includes(id)}
              onChange={(event) =>
                props.onChange(
                  event.target.checked ? [...value, id] : value.filter((other) => other !== id)
                )
              }
            />
            <span className="break-words">{name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export default function WorkSettings({ project, check, people, colleagues }: Props) {
  const url = `/employer/projects/${project.id}/work`
  const form = useForm({
    criteria: check?.criteria ?? [{ name: '', text: '' }],
    share: String(check?.share ?? SHARE_DEFAULT),
    secondShare: String(check?.secondShare ?? SECOND_DEFAULT),
    people: chosenOf(people),
    colleagues: chosenOf(colleagues),
  })
  const { criteria } = form.data
  const errors = form.errors as Record<string, string>
  const change = (index: number, part: Partial<Criterion>) =>
    form.setData(
      'criteria',
      criteria.map((one, at) => (at === index ? { ...one, ...part } : one))
    )
  const share = Number(form.data.share)
  const reviewers = form.data.people.length + form.data.colleagues.length

  function submit(event: FormEvent) {
    event.preventDefault()
    form.put(`${url}/settings`, { preserveScroll: true })
  }

  return (
    <AppLayout title={`Checking the work: ${project.title}`}>
      <Link
        href={check ? url : `/employer/projects/${project.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        {check ? 'Checking the work' : project.title}
      </Link>
      <h1 className="mb-6 text-2xl font-semibold break-words">
        How the work is checked: {project.title}
      </h1>
      <form onSubmit={submit} className="space-y-6">
        <Card className="space-y-4">
          <div>
            <h2 className="font-semibold">Criteria</h2>
            <p className="text-sm text-slate-600">
              A reviewer answers "met", "not met" or "does not apply" to each, and has to write why
              something is not met. Whoever does the work reads the criteria, too.
            </p>
          </div>
          {criteria.map((criterion, index) => (
            <div key={index} className="space-y-3 border-l-2 border-slate-200 pl-4">
              <Field
                label={`Criterion ${index + 1}`}
                name={`criterion-${index}`}
                error={errors[`criteria.${index}.name`]}
              >
                <TextInput
                  name={`criterion-${index}`}
                  required
                  maxLength={WORK_LIMITS.criterionName}
                  placeholder="Every ship is marked"
                  value={criterion.name}
                  onChange={(event) => change(index, { name: event.target.value })}
                />
              </Field>
              <Field
                label="When it is met (optional)"
                name={`criterion-text-${index}`}
                error={errors[`criteria.${index}.text`]}
              >
                <TextArea
                  name={`criterion-text-${index}`}
                  rows={2}
                  maxLength={WORK_LIMITS.criterionText}
                  value={criterion.text}
                  onChange={(event) => change(index, { text: event.target.value })}
                />
              </Field>
              {criteria.length > 1 ? (
                <Button
                  type="button"
                  variant="link"
                  aria-label={`Remove criterion ${index + 1}`}
                  onClick={() =>
                    form.setData(
                      'criteria',
                      criteria.filter((_, at) => at !== index)
                    )
                  }
                >
                  Remove
                </Button>
              ) : null}
            </div>
          ))}
          {errors.criteria ? <Alert kind="error">{errors.criteria}</Alert> : null}
          {criteria.length < WORK_LIMITS.criteria ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => form.setData('criteria', [...criteria, { name: '', text: '' }])}
            >
              Another criterion
            </Button>
          ) : null}
          {check ? (
            <p className="text-sm text-slate-600">
              Other words make another criterion, and its numbers start again. Reviews that were
              sent keep the words they answered.
            </p>
          ) : null}
        </Card>

        <Card className="space-y-4">
          <h2 className="font-semibold">How much is looked at</h2>
          <Field
            label="Drawn by chance, in percent"
            name="share"
            error={errors.share}
            hint={`Decided once when a piece comes in. Of everybody at least ${FEW} pieces are looked at, or all if there are fewer; that is made up for once there are ${FEW_AFTER_PIECES}, or when nothing new came for ${FEW_AFTER_DAYS} days.`}
          >
            <TextInput
              name="share"
              type="number"
              min={1}
              max={100}
              required
              value={form.data.share}
              onChange={(event) => form.setData('share', event.target.value)}
            />
          </Field>
          {share >= 1 && share < 100 ? (
            <p className="text-sm text-slate-700">
              Something can be said about somebody once {MIN_REVIEWED} pieces of theirs are
              reviewed. With {share}% that takes about {Math.ceil((MIN_REVIEWED * 100) / share)}{' '}
              pieces.
            </p>
          ) : null}
          <Field
            label="Of these, looked at by two people, in percent"
            name="secondShare"
            error={errors.secondShare}
            hint="Shows how often two reviewers agree. Without that nobody knows what the numbers are worth."
          >
            <TextInput
              name="secondShare"
              type="number"
              min={0}
              max={100}
              required
              value={form.data.secondShare}
              onChange={(event) => form.setData('secondShare', event.target.value)}
            />
          </Field>
          <p className="text-sm text-slate-600">
            Both count for pieces that come in from now on. What is there already is drawn or not,
            and stays so.
          </p>
        </Card>

        <Card className="space-y-4">
          <div>
            <h2 className="font-semibold">Who reviews</h2>
            <p className="text-sm text-slate-600">
              The app gives out the reviews: never one's own work, in turns, and without the name of
              whose work it is. {REVIEWING_IS_WORK}
            </p>
          </div>
          <Choices
            legend="People with a place in the project"
            hint="They read the work of others, and get an email when some waits for them."
            empty="Nobody has a place yet."
            choices={people}
            value={form.data.people}
            onChange={(value) => form.setData('people', value)}
          />
          <Choices
            legend="Your colleagues"
            hint="Owners and recruiters. They find what waits for them on the page of the project."
            empty="Nobody can open this page."
            choices={colleagues}
            value={form.data.colleagues}
            onChange={(value) => form.setData('colleagues', value)}
          />
          {reviewers < 3 ? (
            <Alert kind="info">
              {reviewers === 0
                ? 'Without a reviewer the pieces that are drawn wait.'
                : 'Choose at least three: somebody else has to be there for the work of a reviewer, and for a second look at it.'}
            </Alert>
          ) : null}
        </Card>
        <Button disabled={form.processing}>Save</Button>
      </form>
    </AppLayout>
  )
}
