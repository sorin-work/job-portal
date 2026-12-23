import { Link, router } from '@inertiajs/react'
import { useRef, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { CriteriaNumbers, type CriterionNumbers, type Numbers } from '~/components/work_checks'
import { Alert, Button, Card, Field } from '~/components/ui'
import { PostFailed, postJson } from '~/lib/post_json'
import {
  ONLY_FOR_A_TALK,
  REVIEWING_IS_WORK,
  TALK,
  TEXT_KEPT_DAYS,
  WHAT_A_PIECE_HOLDS,
  WORK_LIMITS,
} from '@domain/work_checks'

type Props = {
  project: { id: number; title: string }
  check: { share: number; secondShare: number; reviewers: number } | null
  progress: { pieces: number; drawn: number; open: number; sent: number; unassigned: number }
  agreement: string
  people: Array<{ id: number; name: string; hasLeft: boolean; numbers: Numbers | null }>
  criteria: CriterionNumbers[]
  mine: Array<{ id: number; title: string }>
  replies: Array<{
    id: number
    personId: number
    name: string
    title: string
    reply: string
    at: string
  }>
}

type Outcome =
  { kind: 'success'; text: string } | { kind: 'error'; text: string; problems: string[] }

/** What the server said about a file, or why it said nothing. */
function outcomeOf(error: unknown): Outcome {
  if (!(error instanceof PostFailed)) {
    return { kind: 'error', text: 'The site did not answer. Try again.', problems: [] }
  }
  const details = error.details as { problems?: string[] } | null
  return {
    kind: 'error',
    text: error.shown ?? 'That did not work. Reload the page and try again.',
    problems: details?.problems ?? [],
  }
}

function Upload({ projectId }: { projectId: number }) {
  const url = `/employer/projects/${projectId}/work`
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const file = input.current?.files?.[0]
    if (!file) return
    if (file.size > WORK_LIMITS.fileSize) {
      const text = 'The file is too large. Split it into several.'
      return setOutcome({ kind: 'error', text, problems: [] })
    }
    setBusy(true)
    setOutcome(null)
    try {
      const { created, unchanged } = await postJson<{ created: number; unchanged: number }>(
        `${url}/file`,
        { csv: await file.text() }
      )
      setOutcome({
        kind: 'success',
        text: `${created} new ${created === 1 ? 'piece' : 'pieces'} stored.${
          unchanged ? ` ${unchanged} were here already and stay as they are.` : ''
        }`,
      })
      if (input.current) input.current.value = ''
      router.reload()
    } catch (error) {
      setOutcome(outcomeOf(error))
    }
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field
        label="A CSV file"
        name="workFile"
        hint={`Up to ${WORK_LIMITS.file} pieces, with the columns place, id, title, text and link. All of it is stored or nothing, and a piece with an id that is here already is not stored twice.`}
      >
        <input
          ref={input}
          id="workFile"
          name="workFile"
          type="file"
          accept=".csv,text/csv"
          required
          className="block w-full text-sm"
        />
      </Field>
      <a href={`${url}/people.csv`} className="block text-sm text-brand-700 underline">
        Download one with the people of the project to fill in
      </a>
      <Button disabled={busy}>Send it in</Button>
      {outcome ? (
        <Alert kind={outcome.kind}>
          <p>{outcome.text}</p>
          {outcome.kind === 'error' && outcome.problems.length ? (
            <ul className="mt-2 list-disc pl-5">
              {outcome.problems.map((problem) => (
                <li key={problem} className="break-words">
                  {problem}
                </li>
              ))}
            </ul>
          ) : null}
        </Alert>
      ) : null}
    </form>
  )
}

function People({ project, people, agreement }: Props) {
  return (
    <section>
      <h2 className="text-lg font-semibold">People, by name</h2>
      <p className="mb-3 text-sm text-slate-600">
        {ONLY_FOR_A_TALK} {agreement}
      </p>
      {people.length === 0 ? (
        <p className="text-sm text-slate-600">Nobody has a place in the project yet.</p>
      ) : (
        <Card className="p-0">
          <ul className="divide-y divide-slate-100 text-sm">
            {people.map(({ id, name, hasLeft, numbers }) => (
              <li key={id} className="px-5 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link
                    href={`/employer/projects/${project.id}/work/people/${id}`}
                    className="font-medium break-words text-brand-700 hover:underline"
                  >
                    {name}
                  </Link>
                  <span className="text-xs text-slate-500">
                    {hasLeft ? 'Has left. ' : ''}Place number {id}
                  </span>
                </div>
                <p className="text-slate-700">
                  {numbers
                    ? `${numbers.pieces} ${numbers.pieces === 1 ? 'piece' : 'pieces'} came in. ${numbers.text}`
                    : 'No work came in yet.'}
                </p>
                {numbers?.suggestsTalk ? <p className="mt-1 font-medium">{TALK}</p> : null}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  )
}

function Work(props: Props & { check: NonNullable<Props['check']> }) {
  const { project, check, progress, mine, replies } = props
  const url = `/employer/projects/${project.id}/work`
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-8 lg:col-span-2">
        <Card className="space-y-2 text-sm">
          <p>
            {progress.pieces} {progress.pieces === 1 ? 'piece' : 'pieces'} came in and{' '}
            {progress.drawn} {progress.drawn === 1 ? 'was' : 'were'} drawn. {progress.sent}{' '}
            {progress.sent === 1 ? 'review is' : 'reviews are'} done, {progress.open}{' '}
            {progress.open === 1 ? 'is' : 'are'} open.
          </p>
          {progress.unassigned > 0 ? (
            <p>
              {progress.unassigned} {progress.unassigned === 1 ? 'review waits' : 'reviews wait'}{' '}
              for a reviewer: nobody is left who did not do the work or review it already.{' '}
              <Link href={`${url}/settings`} className="text-brand-700 underline">
                Choose more people
              </Link>
            </p>
          ) : null}
          <p className="text-slate-600">
            {check.share}% are drawn, {check.secondShare}% of these for two people, and{' '}
            {check.reviewers} {check.reviewers === 1 ? 'person reviews' : 'people review'}.
          </p>
        </Card>

        {mine.length > 0 ? (
          <Card>
            <h2 className="mb-1 font-semibold">For you to review ({mine.length})</h2>
            <p className="mb-3 text-sm text-slate-600">
              Whose work it is stands on none of these pages until you have sent your review.
            </p>
            <ul className="space-y-1 text-sm">
              {mine.slice(0, 20).map((one) => (
                <li key={one.id}>
                  <Link
                    href={`${url}/reviews/${one.id}`}
                    className="break-words text-brand-700 underline"
                  >
                    {one.title}
                  </Link>
                </li>
              ))}
            </ul>
            {mine.length > 20 ? (
              <p className="mt-2 text-sm text-slate-600">and {mine.length - 20} more after these</p>
            ) : null}
          </Card>
        ) : null}

        <People {...props} />

        <section>
          <h2 className="text-lg font-semibold">Criteria</h2>
          <p className="mb-3 text-sm text-slate-600">
            Over everybody in the project. If one is often not met, or two reviewers often disagree
            about it, look at its words and at the instructions first.
          </p>
          <Card>
            <CriteriaNumbers criteria={props.criteria} />
          </Card>
        </section>

        <section>
          <h2 className="mb-3 text-lg font-semibold">What people answered last</h2>
          {replies.length === 0 ? (
            <p className="text-sm text-slate-600">Nobody has answered a review yet.</p>
          ) : (
            <Card className="p-0">
              <ul className="divide-y divide-slate-100 text-sm">
                {replies.map((one) => (
                  <li key={one.id} className="px-5 py-3">
                    <p className="text-slate-600">
                      <Link
                        href={`${url}/people/${one.personId}`}
                        className="break-words text-brand-700 hover:underline"
                      >
                        {one.name}
                      </Link>{' '}
                      about "{one.title}", {new Date(one.at).toLocaleDateString()}
                    </p>
                    <p className="break-words whitespace-pre-wrap">{one.reply}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </div>

      <aside className="space-y-6">
        <Card className="space-y-3">
          <h2 className="font-semibold">Send in work</h2>
          <p className="text-sm text-slate-700">{WHAT_A_PIECE_HOLDS}</p>
          <p className="text-sm text-slate-700">
            Text and link are deleted after {TEXT_KEPT_DAYS} days. The app never opens a link
            itself.
          </p>
          <Upload projectId={project.id} />
        </Card>
        <Card className="space-y-2 text-sm">
          <h2 className="font-semibold">From a program</h2>
          <p>
            With a token that may write work, a program sends it to{' '}
            <code className="text-xs break-all">POST /api/v1/projects/{project.id}/pieces</code>. It
            names a person by the place number, which stands next to each name here, or by the
            number of their application.
          </p>
          <p>
            An owner makes the token under Company. What to send is described at{' '}
            <a href="/api/v1/openapi.json" className="text-brand-700 underline">
              /api/v1/openapi.json
            </a>
            .
          </p>
        </Card>
        <Card className="text-sm">
          <h2 className="mb-2 font-semibold">Reviewing takes time</h2>
          <p>{REVIEWING_IS_WORK}</p>
        </Card>
      </aside>
    </div>
  )
}

export default function WorkCheck(props: Props) {
  const { project, check } = props
  return (
    <AppLayout title={`Checking the work: ${project.title}`} wide>
      <Link
        href={`/employer/projects/${project.id}`}
        className="text-sm text-brand-700 hover:underline"
      >
        {project.title}
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold">Checking the work</h1>
        {check ? (
          <Link
            href={`/employer/projects/${project.id}/work/settings`}
            className="text-sm text-brand-700 hover:underline"
          >
            Criteria, shares and reviewers
          </Link>
        ) : null}
      </div>
      {check ? (
        <Work {...props} check={check} />
      ) : (
        <Card>
          <p className="mb-3 text-sm text-slate-700">
            Nothing is checked in this project yet. Say first what to look at, and who does it.
          </p>
          <Link
            href={`/employer/projects/${project.id}/work/settings`}
            className="text-sm text-brand-700 underline"
          >
            Set it up
          </Link>
        </Card>
      )}
    </AppLayout>
  )
}
