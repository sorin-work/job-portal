import { useForm } from '@inertiajs/react'
import type { FormEvent } from 'react'
import { Button, Card } from '~/components/ui'

/** Somebody an advert or an applicant can be given to. */
export type Givable = { id: number; name: string; chosen: boolean }

/** Checkboxes for who has something. Nothing when there is nobody to choose. */
function GiveTo(props: {
  people: Givable[]
  action: string
  title: string
  text: string
  /** Asked before somebody loses it. */
  warning: string
}) {
  const before = props.people.filter(({ chosen }) => chosen).map(({ id }) => id)
  const form = useForm({ members: before })
  if (!props.people.length) return null

  function submit(event: FormEvent) {
    event.preventDefault()
    const loses = before.some((id) => !form.data.members.includes(id))
    if (loses && !confirm(props.warning)) return
    form.put(props.action, { preserveScroll: true })
  }

  return (
    <Card>
      <form onSubmit={submit}>
        <fieldset>
          <legend className="mb-1 font-semibold">{props.title}</legend>
          <p className="mb-3 text-sm text-slate-600">{props.text}</p>
          <div className="space-y-1">
            {props.people.map((person) => (
              <label key={person.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={form.data.members.includes(person.id)}
                  onChange={(e) =>
                    form.setData(
                      'members',
                      e.target.checked
                        ? [...form.data.members, person.id]
                        : form.data.members.filter((id) => id !== person.id)
                    )
                  }
                />
                {person.name}
              </label>
            ))}
          </div>
        </fieldset>
        {form.errors.members ? (
          <p className="mt-1 text-sm text-red-700">{form.errors.members}</p>
        ) : null}
        <Button variant="secondary" className="mt-3" disabled={form.processing || !form.isDirty}>
          Save
        </Button>
      </form>
    </Card>
  )
}

const keyOf = (people: Givable[]) =>
  people.map(({ id, chosen }) => `${id}${chosen ? '+' : ''}`).join()

/** On the form of an advert. */
export function HiringManagers(props: { jobId: number; managers: Givable[] }) {
  return (
    <GiveTo
      key={keyOf(props.managers)}
      people={props.managers}
      action={`/employer/jobs/${props.jobId}/hiring-managers`}
      title="Hiring managers"
      text="They see and handle this advert with its applicants, and nothing of the others."
      warning="Whoever loses the advert does not see its applicants any more and is taken out of the talks with them. Go on?"
    />
  )
}

/** On the page of an applicant. */
export function Interviewers(props: { applicationId: number; interviewers: Givable[] }) {
  return (
    <GiveTo
      key={keyOf(props.interviewers)}
      people={props.interviewers}
      action={`/employer/applications/${props.applicationId}/interviewers`}
      title="Interviewers"
      text="They see the CV, the profile and the cover letter, and can add a note, a rating and a form about the talk. Choosing them for a talk does the same."
      warning="Whoever loses the applicant is taken out of the talk with them as well. Go on?"
    />
  )
}
