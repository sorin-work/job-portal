import { test } from '@japa/runner'
import { csvCell, toCsv } from '#domain/csv'

test.group('csv', () => {
  test('quotes commas, quotes and line breaks', ({ assert }) => {
    assert.equal(csvCell('a,b'), '"a,b"')
    assert.equal(csvCell('say "hi"'), '"say ""hi"""')
    assert.equal(csvCell('two\nlines'), '"two\nlines"')
  })

  test('defuses formulas', ({ assert }) => {
    assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`)
    assert.equal(csvCell('+1 555'), "'+1 555")
  })

  test('a whole file', ({ assert }) => {
    assert.equal(toCsv(['a', 'b'], [[1, null]]), 'a,b\r\n1,\r\n')
  })
})
