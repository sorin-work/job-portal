import { Link, router, useForm } from '@inertiajs/react'
import { useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Button, Card, Select, TextInput } from '~/components/ui'
import { useMay } from '~/lib/use_may'
import { LABEL_HINT, LABEL_LIMITS } from '@domain/labels'

type Label = { id: number; name: string; people: number }

type Props = { labels: Label[]; limit: number }

const people = (count: number) => (count === 1 ? '1 person' : `${count} people`)

function Change({ label, others, done }: { label: Label; others: Label[]; done: () => void }) {
  const name = useForm({ name: label.name })
  const merge = useForm({ into: '' })
  const target = others.find((other) => String(other.id) === merge.data.into)

  function rename(event: FormEvent) {
    event.preventDefault()
    name.put(`/employer/labels/${label.id}`, { preserveScroll: true, onSuccess: done })
  }

  function join(event: FormEvent) {
    event.preventDefault()
    if (!target) return
    const question = `Everybody with "${label.name}" gets "${target.name}", and "${label.name}" is gone. This cannot be undone.`
    if (confirm(question)) merge.post(`/employer/labels/${label.id}/merge`)
  }

  function remove() {
    const question = `Delete "${label.name}"? It is taken off everybody who has it. This cannot be undone.`
    if (confirm(question)) router.delete(`/employer/labels/${label.id}`)
  }

  return (
    <div className="mt-3 space-y-3 rounded-md bg-slate-50 p-3">
      <form onSubmit={rename} className="flex flex-wrap items-end gap-2">
        <label className="grow text-sm">
          <span className="mb-1 block font-medium text-slate-700">New name</span>
          <TextInput
            id={`name-${label.id}`}
            name="name"
            maxLength={LABEL_LIMITS.name}
            value={name.data.name}
            onChange={(event) => name.setData('name', event.target.value)}
          />
        </label>
        <Button variant="secondary" disabled={name.processing || !name.data.name.trim()}>
          Rename
        </Button>
        {name.errors.name ? (
          <p role="alert" className="w-full text-sm text-red-700">
            {name.errors.name}
          </p>
        ) : null}
      </form>
      {others.length ? (
        <form onSubmit={join} className="flex flex-wrap items-end gap-2">
          <label className="grow text-sm">
            <span className="mb-1 block font-medium text-slate-700">Means the same as</span>
            <Select
              id={`into-${label.id}`}
              name="into"
              value={merge.data.into}
              onChange={(event) => merge.setData('into', event.target.value)}
            >
              <option value="">Choose a label</option>
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.name}
                </option>
              ))}
            </Select>
          </label>
          <Button variant="secondary" disabled={merge.processing || !target}>
            Merge
          </Button>
        </form>
      ) : null}
      <div className="flex items-center justify-between">
        <Button type="button" variant="danger" onClick={remove}>
          Delete
        </Button>
        <Button type="button" variant="link" onClick={done}>
          Close
        </Button>
      </div>
    </div>
  )
}

export default function Labels({ labels, limit }: Props) {
  const manage = useMay()('labels.manage')
  const [open, setOpen] = useState<number | null>(null)
  return (
    <AppLayout title="Labels and lists">
      <Link href="/employer/jobs" className="text-sm text-brand-700 hover:underline">
        Your adverts
      </Link>
      <h1 className="mb-1 text-2xl font-semibold">Labels and lists</h1>
      <p className="mb-6 text-sm text-slate-600">
        A label is a list as well: open one to see everybody who has it, across adverts. You put
        labels on people where you work with them: on the page of an applicant, in the list of
        applicants of an advert, and on your contact requests.
      </p>
      {labels.length === 0 ? (
        <Card>
          <p className="text-sm text-slate-600">
            No labels yet. Open an applicant and write the first one.
          </p>
        </Card>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {labels.map((label) => (
              <li key={label.id} className="px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Link
                    href={`/employer/labels/${label.id}`}
                    className="min-w-0 font-medium break-words hover:underline"
                  >
                    {label.name}
                  </Link>
                  <span className="flex items-center gap-4 text-sm text-slate-600">
                    {people(label.people)}
                    {manage ? (
                      <button
                        type="button"
                        aria-expanded={open === label.id}
                        aria-label={`Change the label ${label.name}`}
                        className="text-brand-700 hover:underline"
                        onClick={() => setOpen(open === label.id ? null : label.id)}
                      >
                        Change
                      </button>
                    ) : null}
                  </span>
                </div>
                {manage && open === label.id ? (
                  <Change
                    key={`${label.id}-${label.name}`}
                    label={label}
                    others={labels.filter((other) => other.id !== label.id)}
                    done={() => setOpen(null)}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <p className="mt-4 text-xs text-slate-500">
        {LABEL_HINT} A label goes when somebody withdraws the application or deletes their account,
        and from contacts when your company does not find them in the talent pool any more.
        {manage
          ? ` Your company can have ${limit} labels.`
          : ' Owners and recruiters rename, merge and delete labels.'}
      </p>
    </AppLayout>
  )
}
