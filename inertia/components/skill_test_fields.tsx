import type { InertiaFormProps } from '@inertiajs/react'
import { Field, TextInput } from '~/components/ui'
import { PROFILE_LIMITS } from '@domain/profile'
import {
  SKILL_TEST_MINUTES,
  SKILL_TEST_PASS_PERCENT,
  SKILL_TEST_QUESTIONS,
} from '@domain/skill_tests'

export type BankTest = {
  id: number
  name: string
  enabled: boolean
  questionCount: number
  minutes: number
  passPercent: number
  active: number
  retired: number
}

type TestForm = {
  name: string
  enabled: boolean
  questionCount: string
  minutes: string
  passPercent: string
}

export function skillTestForm(test: BankTest | null): TestForm {
  return {
    name: test?.name ?? '',
    enabled: test?.enabled ?? true,
    questionCount: String(test?.questionCount ?? SKILL_TEST_QUESTIONS.default),
    minutes: String(test?.minutes ?? SKILL_TEST_MINUTES.default),
    passPercent: String(test?.passPercent ?? SKILL_TEST_PASS_PERCENT.default),
  }
}

/** Name and rules of a test, for adding and editing one. */
export default function SkillTestFields({ form }: { form: InertiaFormProps<TestForm> }) {
  const number = (
    name: 'questionCount' | 'minutes' | 'passPercent',
    label: string,
    { min, max }: { min: number; max: number }
  ) => (
    <Field label={label} name={name} error={form.errors[name]} hint={`${min} to ${max}`}>
      <TextInput
        name={name}
        type="number"
        min={min}
        max={max}
        required
        value={form.data[name]}
        onChange={(e) => form.setData(name, e.target.value)}
      />
    </Field>
  )
  return (
    <>
      <Field
        label="Skill"
        name="name"
        error={form.errors.name}
        hint="As adverts and profiles name it. Upper and lower case do not matter."
      >
        <TextInput
          name="name"
          required
          maxLength={PROFILE_LIMITS.skillName}
          value={form.data.name}
          onChange={(e) => form.setData('name', e.target.value)}
        />
      </Field>
      <div className="grid gap-4 md:grid-cols-3">
        {number('questionCount', 'Questions in a test', SKILL_TEST_QUESTIONS)}
        {number('minutes', 'Minutes', SKILL_TEST_MINUTES)}
        {number('passPercent', 'Percent right to pass', SKILL_TEST_PASS_PERCENT)}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={form.data.enabled}
          onChange={(e) => form.setData('enabled', e.target.checked)}
        />
        Offer this test once it has enough questions
      </label>
    </>
  )
}
