import { Link, router, useForm } from '@inertiajs/react'
import { useRef, useState, type FormEvent } from 'react'
import AppLayout from '~/layouts/app_layout'
import AdminNav from '~/components/admin_nav'
import QuestionText from '~/components/question_text'
import SkillTestFields, { skillTestForm, type BankTest } from '~/components/skill_test_fields'
import { Alert, Button, Card, Field, TextArea, TextInput } from '~/components/ui'
import { SKILL_QUESTION_LIMITS } from '@domain/skill_tests'

type Question = {
  id: number
  prompt: string
  options: Array<{ text: string; right: boolean }>
  retired: boolean
}

const EXAMPLE = `## What does \`typeof null\` give?
- [x] "object"
- [ ] "null"
- [ ] "undefined"`

function QuestionForm(props: { url: string; question: Question | null; onDone: () => void }) {
  const { question, url } = props
  const prefix = `question-${question?.id ?? 'new'}`
  const form = useForm({
    prompt: question?.prompt ?? '',
    options: question?.options ?? Array.from({ length: 4 }, () => ({ text: '', right: false })),
  })
  const setOption = (index: number, change: Partial<Question['options'][number]>) =>
    form.setData(
      'options',
      form.data.options.map((option, i) => (i === index ? { ...option, ...change } : option))
    )

  function submit(event: FormEvent) {
    event.preventDefault()
    form.transform((data) => ({
      ...data,
      options: data.options.filter((option) => option.text.trim() || option.right),
    }))
    const options = {
      preserveScroll: true,
      onSuccess: () => {
        if (!question) form.reset()
        props.onDone()
      },
    }
    if (question) form.put(`${url}/${question.id}`, options)
    else form.post(url, options)
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-md bg-slate-50 p-4">
      <Field
        label="Question"
        name={`${prefix}-prompt`}
        error={form.errors.prompt}
        hint="Put code between backticks, or between lines of three backticks."
      >
        <TextArea
          name={`${prefix}-prompt`}
          rows={4}
          required
          maxLength={SKILL_QUESTION_LIMITS.prompt}
          value={form.data.prompt}
          onChange={(e) => form.setData('prompt', e.target.value)}
        />
      </Field>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">
          Answers, with a tick at each right one
        </legend>
        {form.data.options.map((option, index) => (
          <div key={index} className="flex items-center gap-3">
            <input
              type="checkbox"
              aria-label={`Answer ${index + 1} is right`}
              checked={option.right}
              onChange={(e) => setOption(index, { right: e.target.checked })}
            />
            <TextInput
              name={`${prefix}-option-${index}`}
              aria-label={`Answer ${index + 1}`}
              maxLength={SKILL_QUESTION_LIMITS.option}
              value={option.text}
              onChange={(e) => setOption(index, { text: e.target.value })}
            />
          </div>
        ))}
        <p className="text-xs text-slate-500">
          Everybody gets them in another order, so avoid "all of the above".
        </p>
        {form.data.options.length < SKILL_QUESTION_LIMITS.options.max ? (
          <Button
            type="button"
            variant="link"
            onClick={() =>
              form.setData('options', [...form.data.options, { text: '', right: false }])
            }
          >
            Add an answer
          </Button>
        ) : null}
      </fieldset>
      <div className="flex gap-3">
        <Button disabled={form.processing}>{question ? 'Save question' : 'Add question'}</Button>
        {question ? (
          <Button type="button" variant="secondary" onClick={props.onDone}>
            Close
          </Button>
        ) : null}
      </div>
    </form>
  )
}

function QuestionItem({ url, question }: { url: string; question: Question }) {
  const [editing, setEditing] = useState(false)
  if (editing) {
    return <QuestionForm url={url} question={question} onDone={() => setEditing(false)} />
  }
  return (
    <div className={question.retired ? 'text-slate-500' : 'text-slate-900'}>
      {question.retired ? <p className="text-xs font-medium">Retired</p> : null}
      <QuestionText text={question.prompt} />
      <ul className="mt-2 space-y-1 text-sm">
        {question.options.map((option, index) => (
          <li key={index} className={option.right ? 'font-medium' : undefined}>
            <QuestionText text={option.text} />
            {option.right ? <span className="text-green-800"> (right)</span> : null}
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-4 text-sm">
        <button
          type="button"
          className="text-brand-700 hover:underline"
          onClick={() => setEditing(true)}
        >
          Edit<span className="sr-only"> question: {question.prompt}</span>
        </button>
        <button
          type="button"
          className="text-slate-700 hover:underline"
          onClick={() =>
            router.post(
              `${url}/${question.id}/${question.retired ? 'restore' : 'retire'}`,
              {},
              { preserveScroll: true }
            )
          }
        >
          {question.retired ? 'Bring back' : 'Retire'}
          <span className="sr-only"> question: {question.prompt}</span>
        </button>
      </div>
    </div>
  )
}

function ImportForm({ url }: { url: string }) {
  const form = useForm<{ file: File | null }>({ file: null })
  const input = useRef<HTMLInputElement>(null)

  function submit(event: FormEvent) {
    event.preventDefault()
    form.post(url, {
      forceFormData: true,
      preserveScroll: true,
      onSuccess: () => {
        form.reset()
        if (input.current) input.current.value = ''
      },
    })
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <h2 className="text-lg font-semibold">Import from a file</h2>
      <p className="text-sm text-slate-600">
        A text file with one block per question. Questions the test has already are left as they
        are, and a file with a mistake in it changes nothing.
      </p>
      <pre className="overflow-x-auto rounded bg-slate-100 p-3 text-sm">{EXAMPLE}</pre>
      <label htmlFor="file" className="block text-sm font-medium text-slate-700">
        File (.txt or .md)
      </label>
      <input
        ref={input}
        id="file"
        type="file"
        accept=".txt,.md,text/plain"
        className="block text-sm"
        onChange={(e) => form.setData('file', e.target.files?.[0] ?? null)}
      />
      {form.errors.file ? (
        <p role="alert" className="text-sm whitespace-pre-line text-red-700">
          {form.errors.file}
        </p>
      ) : null}
      <Button variant="secondary" disabled={!form.data.file || form.processing}>
        Import
      </Button>
    </form>
  )
}

export default function AdminSkillTest(props: { test: BankTest; questions: Question[] }) {
  const { test, questions } = props
  const form = useForm(skillTestForm(test))
  const url = `/admin/skill-tests/${test.id}`
  const missing = test.questionCount - test.active

  function submit(event: FormEvent) {
    event.preventDefault()
    form.put(url, { preserveScroll: true })
  }

  return (
    <AppLayout title={`Skill test: ${test.name}`} wide>
      <AdminNav />
      <Link href="/admin/skill-tests" className="text-sm text-brand-700 hover:underline">
        All skill tests
      </Link>
      <h1 className="mb-4 text-2xl font-semibold">{test.name}</h1>
      <div className="space-y-6">
        {missing > 0 ? (
          <Alert kind="info">
            Not offered yet: {missing} more {missing === 1 ? 'question is' : 'questions are'}{' '}
            needed.
          </Alert>
        ) : test.active < 2 * test.questionCount ? (
          <Alert kind="info">
            With fewer than {2 * test.questionCount} questions, somebody who tries again gets some
            of the same ones.
          </Alert>
        ) : null}
        <Card>
          <form onSubmit={submit} className="space-y-4">
            <h2 className="text-lg font-semibold">Rules</h2>
            <SkillTestFields form={form} />
            <Button disabled={form.processing}>Save</Button>
          </form>
        </Card>
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Add a question</h2>
          <QuestionForm url={`${url}/questions`} question={null} onDone={() => {}} />
        </Card>
        <Card>
          <ImportForm url={`${url}/import`} />
        </Card>
        <Card>
          <h2 className="text-lg font-semibold">
            Questions ({test.active}
            {test.retired ? `, ${test.retired} retired` : ''})
          </h2>
          <ul className="divide-y divide-slate-100">
            {questions.map((question) => (
              <li key={question.id} className="py-4">
                <QuestionItem url={`${url}/questions`} question={question} />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </AppLayout>
  )
}
