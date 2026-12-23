import { test } from '@japa/runner'
import { LABEL_LIMITS, cleanLabel, labelKey, labelProblem } from '#domain/labels'
import { labelManyValidator, labelValidator } from '#validators/label'

test.group('Names of labels', () => {
  test('what looks the same is the same label', ({ assert }) => {
    for (const typed of ['Java', 'java', 'Java ', ' JAVA', 'Ja\u200Bva', 'Ｊａｖａ', 'Java\n']) {
      assert.equal(labelKey(typed), 'java', JSON.stringify(typed))
    }
    assert.equal(labelKey('To  call\tin spring'), labelKey('to call in Spring'))
    // Written with one sign or with two.
    assert.equal(labelKey('Zu\u0308rich'), labelKey('Z\u00FCrich'))
    for (const other of ['JavaScript', 'Java 8', 'C', 'C#', 'C++']) {
      assert.notEqual(labelKey(other), 'java')
    }
    assert.notEqual(labelKey('C#'), labelKey('C++'))
  })

  test('the name keeps how it was written', ({ assert }) => {
    assert.equal(cleanLabel('  To  call in\nspring '), 'To call in spring')
  })

  test('a name needs something to read and has an end', ({ assert }) => {
    for (const empty of ['', '   ', '\u200B', '--', '\n']) assert.isNotNull(labelProblem(empty))
    for (const fine of ['Java', '李', '⭐', 'x'.repeat(LABEL_LIMITS.name)]) {
      assert.isNull(labelProblem(fine), fine)
    }
    assert.match(labelProblem('x'.repeat(LABEL_LIMITS.name + 1))!, /40 characters/)
    // Signs count, not the units JavaScript stores them in.
    assert.isNull(labelProblem('😀'.repeat(LABEL_LIMITS.name)))
  })

  test('forms are checked and cleaned by the same rules', async ({ assert }) => {
    assert.deepEqual(await labelValidator.validate({ name: ' Java  8 ' }), { name: 'Java 8' })
    for (const name of [undefined, 7, '', '  ', 'x'.repeat(41), 'x'.repeat(5000)]) {
      await assert.rejects(() => labelValidator.validate({ name }))
    }
    const many = (people: unknown) => labelManyValidator.validate({ name: 'Java', people })
    await assert.doesNotReject(() => many([1, 2]))
    for (const people of [
      undefined,
      [],
      ['x'],
      [-1],
      [1.5],
      [3_000_000_000],
      Array(51).fill(1),
      { id: 1 },
    ]) {
      await assert.rejects(() => many(people))
    }
  })
})
