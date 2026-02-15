import { test } from '@japa/runner'
import { checkAnswers, type QuestionSpec } from '#domain/screening'

const questions: QuestionSpec[] = [
  { id: 1, prompt: 'Right to work?', kind: 'yes_no', required: true },
  { id: 2, prompt: 'Notice period?', kind: 'text', required: false },
]

test.group('checkAnswers', () => {
  test('keeps trimmed answers to known questions', ({ assert }) => {
    const result = checkAnswers(questions, { 1: 'yes', 2: '  one month ', 99: 'ignored' })
    assert.deepEqual(result.errors, {})
    assert.deepEqual(result.answers, [
      { questionId: 1, answer: 'yes' },
      { questionId: 2, answer: 'one month' },
    ])
  })

  test('requires required questions and checks yes or no', ({ assert }) => {
    assert.deepEqual(checkAnswers(questions, {}).errors, {
      'answers.1': 'Please answer this question.',
    })
    assert.deepEqual(checkAnswers(questions, { 1: 'maybe' }).errors, {
      'answers.1': 'Choose yes or no.',
    })
  })

  test('limits the length', ({ assert }) => {
    const result = checkAnswers(questions, { 1: 'no', 2: 'x'.repeat(2001) })
    assert.include(Object.keys(result.errors), 'answers.2')
  })

  test('survives garbage input', ({ assert }) => {
    assert.include(Object.keys(checkAnswers(questions, 'nonsense').errors), 'answers.1')
    assert.include(Object.keys(checkAnswers(questions, { 1: ['yes'] }).errors), 'answers.1')
  })
})
