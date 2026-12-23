import { Link, router, useForm } from '@inertiajs/react'
import { useRef, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import { Alert, Button, Card, Field, Select, TextArea, TextInput } from '~/components/ui'
import { Documents, type ShownDocument } from '~/components/case_parts'
import {
  CASE_DOCUMENTS_MAX,
  CASE_FILE_MEGABYTES,
  CASE_MINUTES,
  CASE_POINTS,
  CASE_TEXT_MAX,
  CASE_TITLE_MAX,
  DOCUMENT_KINDS,
  DOCUMENT_TEXT_MAX,
  DOCUMENT_TITLE_MAX,
  POINT_TEXT_MAX,
  POINT_TITLE_MAX,
  type CaseCopy,
  type DocumentKind,
} from '@domain/written_case'

type Point = { title: string; lookFor: string }

type Props = {
  job: { id: number; title: string }
  saved: boolean
  modelAvailable: boolean
  writtenCase: Omit<CaseCopy, 'documents'> & {
    enabled: boolean
    suggestsScores: boolean
    documents: ShownDocument[]
  }
}

function PointsEditor(props: {
  value: Point[]
  onChange: (value: Point[]) => void
  errors: Record<string, string>
}) {
  const { value, onChange, errors } = props
  const set = (index: number, patch: Partial<Point>) =>
    onChange(value.map((point, i) => (i === index ? { ...point, ...patch } : point)))
  return (
    <div className="space-y-3">
      {value.map((point, index) => {
        const field = (part: string) => `points.${index}.${part}`
        return (
          <fieldset key={index} className="space-y-3 rounded-md border border-slate-200 p-3">
            <legend className="px-1 text-sm font-medium text-slate-700">Point {index + 1}</legend>
            <Field label="A good answer" name={field('title')} error={errors[field('title')]}>
              <TextInput
                name={field('title')}
                maxLength={POINT_TITLE_MAX}
                value={point.title}
                onChange={(event) => set(index, { title: event.target.value })}
                required
              />
            </Field>
            <Field
              label="How you can tell (optional)"
              name={field('lookFor')}
              error={errors[field('lookFor')]}
            >
              <TextArea
                name={field('lookFor')}
                rows={2}
                maxLength={POINT_TEXT_MAX}
                value={point.lookFor}
                onChange={(event) => set(index, { lookFor: event.target.value })}
              />
            </Field>
            {value.length > CASE_POINTS.min ? (
              <div className="text-right">
                <Button
                  type="button"
                  variant="link"
                  aria-label={`Remove point ${index + 1}`}
                  onClick={() => onChange(value.filter((_, i) => i !== index))}
                >
                  Remove
                </Button>
              </div>
            ) : null}
          </fieldset>
        )
      })}
      {errors.points ? <p className="text-sm text-red-700">{errors.points}</p> : null}
      {value.length < CASE_POINTS.max ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => onChange([...value, { title: '', lookFor: '' }])}
        >
          Add a point
        </Button>
      ) : null}
    </div>
  )
}

function AddDocument({ jobId }: { jobId: number }) {
  const form = useForm<{ kind: DocumentKind; title: string; body: string; file: File | null }>({
    kind: 'pdf',
    title: '',
    body: '',
    file: null,
  })
  const picker = useRef<HTMLInputElement>(null)
  const { kind } = form.data

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform(({ title, body, file }) =>
      kind === 'text' ? { kind, title, body } : { kind, title, file }
    )
    form.post(`/employer/jobs/${jobId}/case/documents`, {
      preserveScroll: true,
      forceFormData: true,
      onSuccess: () => {
        form.reset('title', 'body', 'file')
        if (picker.current) picker.current.value = ''
      },
    })
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-4 border-t border-slate-200 pt-4">
      <h3 className="text-sm font-semibold text-slate-700">Add a document</h3>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Kind" name="kind">
          <Select
            name="kind"
            value={kind}
            onChange={(event) => form.setData('kind', event.target.value as DocumentKind)}
          >
            {(Object.keys(DOCUMENT_KINDS) as DocumentKind[]).map((key) => (
              <option key={key} value={key}>
                {key === 'pdf' ? 'A PDF' : 'Text to paste'}
              </option>
            ))}
          </Select>
        </Field>
        <div className="md:col-span-2">
          <Field label="Name of the document" name="document-title" error={form.errors.title}>
            <TextInput
              name="document-title"
              maxLength={DOCUMENT_TITLE_MAX}
              value={form.data.title}
              onChange={(event) => form.setData('title', event.target.value)}
              required
            />
          </Field>
        </div>
      </div>
      {kind === 'text' ? (
        <Field label="Text" name="body" error={form.errors.body} hint="Shown as it is.">
          <TextArea
            name="body"
            rows={8}
            maxLength={DOCUMENT_TEXT_MAX}
            value={form.data.body}
            onChange={(event) => form.setData('body', event.target.value)}
            required
          />
        </Field>
      ) : (
        <Field
          label="File"
          name="document-file"
          error={form.errors.file}
          hint={`A PDF of up to ${CASE_FILE_MEGABYTES} MB. Candidates download it.`}
        >
          <input
            ref={picker}
            id="document-file"
            type="file"
            accept="application/pdf,.pdf"
            className="text-sm"
            onChange={(event) => form.setData('file', event.target.files?.[0] ?? null)}
            required
          />
        </Field>
      )}
      <Button variant="secondary" disabled={form.processing}>
        Add the document
      </Button>
    </form>
  )
}

function DocumentsCard(props: { jobId: number; documents: ShownDocument[]; saved: boolean }) {
  const { jobId, documents, saved } = props
  const [busy, setBusy] = useState(false)
  return (
    <Card>
      <h2 className="mb-1 text-sm font-semibold text-slate-700">Documents to read</h2>
      <p className="text-xs text-slate-500">
        Up to {CASE_DOCUMENTS_MAX}. Reading them is part of the time. Leave out names and numbers of
        real customers and colleagues.
      </p>
      <Documents documents={documents} />
      {documents.length ? (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1" aria-label="Remove documents">
          {documents.map((document) => (
            <li key={document.id}>
              <Button
                type="button"
                variant="link"
                disabled={busy}
                onClick={() => {
                  if (!confirm(`Remove "${document.title}"? Whoever has started keeps it.`)) return
                  router.delete(`/employer/jobs/${jobId}/case/documents/${document.id}`, {
                    preserveScroll: true,
                    onStart: () => setBusy(true),
                    onFinish: () => setBusy(false),
                  })
                }}
              >
                Remove {document.title}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {!saved ? (
        <p className="mt-3 text-sm text-slate-600">Save the case first, then add documents.</p>
      ) : documents.length < CASE_DOCUMENTS_MAX ? (
        <AddDocument jobId={jobId} />
      ) : null}
    </Card>
  )
}

export default function CasePage({ job, saved, modelAvailable, writtenCase }: Props) {
  const form = useForm({
    enabled: writtenCase.enabled,
    title: writtenCase.title,
    text: writtenCase.text,
    minutes: String(writtenCase.minutes),
    points: writtenCase.points.map(({ title, lookFor }): Point => ({
      title,
      lookFor: lookFor ?? '',
    })),
    suggestsScores: writtenCase.suggestsScores,
  })
  const errors = form.errors as Record<string, string>

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({ ...data, minutes: Number(data.minutes) }))
    form.put(`/employer/jobs/${job.id}/case`, {
      preserveScroll: true,
      onSuccess: () => form.setDefaults(),
    })
  }

  return (
    <AppLayout title={`Case: ${job.title}`}>
      <Link
        href={`/employer/jobs/${job.id}/applicants`}
        className="text-sm text-brand-700 hover:underline"
      >
        Applicants for {job.title}
      </Link>
      <h1 className="text-2xl font-semibold">Case to work through</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">
        A short case from your daily work that you send to single applicants. They read the task and
        your documents and answer in writing or with a PDF. You read the answer next to your list of
        what a good one shows. Nothing here moves or rejects anybody.
      </p>

      {Object.keys(errors).length ? (
        <div className="mb-6">
          <Alert kind="error">Not saved. Please look at the fields marked below.</Alert>
        </div>
      ) : null}

      <form onSubmit={submit} className="space-y-6">
        <Card className="text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.data.enabled}
              onChange={(event) => form.setData('enabled', event.target.checked)}
            />
            <span>
              <span className="font-medium">The case is on</span>
              <span className="block text-slate-500">
                Off stops new invitations and those not started yet. Whoever has started goes on.
              </span>
            </span>
          </label>
        </Card>

        <Card className="space-y-4">
          <Field
            label="Title"
            name="title"
            error={errors.title}
            hint="Candidates see it before they start."
          >
            <TextInput
              name="title"
              maxLength={CASE_TITLE_MAX}
              value={form.data.title}
              onChange={(event) => form.setData('title', event.target.value)}
              required
            />
          </Field>
          <Field
            label="The task"
            name="text"
            error={errors.text}
            hint="Markdown works. Say what you want to get, and for whom it is. Candidates see it once they start."
          >
            <TextArea
              name="text"
              rows={12}
              maxLength={CASE_TEXT_MAX}
              value={form.data.text}
              onChange={(event) => form.setData('text', event.target.value)}
              required
            />
          </Field>
          <Field
            label="Time limit (minutes)"
            name="minutes"
            error={errors.minutes}
            hint={`Between ${CASE_MINUTES.min} and ${CASE_MINUTES.max}, with the reading. A case is unpaid, so it is short on purpose: longer than two hours is work, and work is paid.`}
          >
            <TextInput
              name="minutes"
              type="number"
              className="max-w-32"
              min={CASE_MINUTES.min}
              max={CASE_MINUTES.max}
              value={form.data.minutes}
              onChange={(event) => form.setData('minutes', event.target.value)}
              required
            />
          </Field>
        </Card>

        <Card>
          <h2 className="mb-1 text-sm font-semibold text-slate-700">What a good answer shows</h2>
          <p className="mb-4 text-xs text-slate-500">
            Decide this before you read any answer, so that everybody is read the same way.
            Candidates are told that there is a list, not what is on it.
          </p>
          <PointsEditor
            value={form.data.points}
            onChange={(points) => form.setData('points', points)}
            errors={errors}
          />
        </Card>

        <Card className="text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={form.data.suggestsScores}
              onChange={(event) => form.setData('suggestsScores', event.target.checked)}
            />
            <span>
              <span className="font-medium">An AI model may suggest scores</span>
              <span className="block text-slate-500">
                For each point of the list, with quotes from the answer. You read it as well, and
                what you say counts. Candidates are told before they start; for those who started
                before you switched this on, nothing is suggested.
                {modelAvailable ? '' : ' No model is set up on this site at the moment.'}
              </span>
            </span>
          </label>
        </Card>

        <div className="flex flex-wrap items-center gap-4">
          <Button disabled={form.processing}>Save the case</Button>
          {saved ? (
            form.isDirty ? (
              <span className="text-sm text-slate-500">Save it to try it.</span>
            ) : (
              <Link
                href={`/employer/jobs/${job.id}/case/trial`}
                className="text-sm font-medium text-brand-700 underline"
              >
                Try it yourself
              </Link>
            )
          ) : null}
        </div>
      </form>

      <div className="mt-6">
        <DocumentsCard jobId={job.id} documents={writtenCase.documents} saved={saved} />
      </div>
    </AppLayout>
  )
}
