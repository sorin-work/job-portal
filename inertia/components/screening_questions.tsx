import { Card, Field, TextArea } from '~/components/ui'
import type { QuestionSpec } from '@domain/screening'

/**
 * The questions of an advert, when applying. Answers are kept as `q<id>`, the
 * way the form sends them; errors come back as `answers.<id>`.
 */
export default function ScreeningQuestions(props: {
  company: string
  questions: QuestionSpec[]
  answers: Record<string, string>
  errors: Record<string, string>
  onChange: (answers: Record<string, string>) => void
}) {
  const { questions, answers, errors } = props
  if (!questions.length) return null

  const setAnswer = (id: number, value: string) => props.onChange({ ...answers, [`q${id}`]: value })

  return (
    <Card className="space-y-4">
      <h2 className="font-semibold">Questions from {props.company}</h2>
      {questions.map((question) => {
        const name = `answers.${question.id}`
        const label = question.prompt + (question.required ? '' : ' (optional)')
        return question.kind === 'yes_no' ? (
          <fieldset key={question.id}>
            <legend className="text-sm font-medium text-slate-700">{label}</legend>
            <div className="mt-1 flex gap-6 text-sm">
              {['yes', 'no'].map((value) => (
                <label key={value} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name={name}
                    value={value}
                    checked={answers[`q${question.id}`] === value}
                    onChange={() => setAnswer(question.id, value)}
                  />
                  {value === 'yes' ? 'Yes' : 'No'}
                </label>
              ))}
            </div>
            {errors[name] ? <p className="text-sm text-red-700">{errors[name]}</p> : null}
          </fieldset>
        ) : (
          <Field key={question.id} label={label} name={name} error={errors[name]}>
            <TextArea
              name={name}
              rows={3}
              value={answers[`q${question.id}`] ?? ''}
              onChange={(e) => setAnswer(question.id, e.target.value)}
            />
          </Field>
        )
      })}
    </Card>
  )
}
