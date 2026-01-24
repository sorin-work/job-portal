import { test } from '@japa/runner'
import { jobSearchQuery, parseJobSearch } from '#domain/job_search'

test.group('parseJobSearch', () => {
  test('defaults for an empty query string', ({ assert }) => {
    assert.deepEqual(parseJobSearch({}), {
      q: '',
      remote: [],
      type: [],
      seniority: [],
      location: '',
      tag: '',
      salaryMin: null,
      currency: null,
      sort: 'newest',
      page: 1,
    })
  })

  test('reads lists from commas or repeated keys and drops unknown values', ({ assert }) => {
    const search = parseJobSearch({
      remote: 'remote,hybrid,space',
      type: ['contract', 'contract', 'gig'],
    })
    assert.deepEqual(search.remote, ['remote', 'hybrid'])
    assert.deepEqual(search.type, ['contract'])
  })

  test('words sort by relevance unless asked otherwise', ({ assert }) => {
    assert.equal(parseJobSearch({ q: 'go developer' }).sort, 'relevance')
    assert.equal(parseJobSearch({ q: 'go', sort: 'newest' }).sort, 'newest')
  })

  test('ignores bad numbers and odd tags', ({ assert }) => {
    const search = parseJobSearch({ salary_min: '-5', page: '0', tag: 'C++', currency: 'xyz' })
    assert.isNull(search.salaryMin)
    assert.equal(search.page, 1)
    assert.equal(search.tag, '')
    assert.isNull(search.currency)
  })

  test('squeezes whitespace and caps the length of free text', ({ assert }) => {
    assert.equal(parseJobSearch({ q: '  senior    rust  ' }).q, 'senior rust')
    assert.lengthOf(parseJobSearch({ q: 'x'.repeat(500) }).q, 200)
  })
})

test.group('jobSearchQuery', () => {
  test('round trips through the parser', ({ assert }) => {
    const search = parseJobSearch({
      q: 'data engineer',
      remote: 'remote',
      seniority: 'senior,lead',
      salary_min: '60000',
      currency: 'eur',
      page: '3',
    })
    const again = parseJobSearch(Object.fromEntries(new URLSearchParams(jobSearchQuery(search))))
    assert.deepEqual(again, search)
  })

  test('leaves out the defaults', ({ assert }) => {
    assert.equal(jobSearchQuery(parseJobSearch({ q: 'go' })), 'q=go')
    assert.equal(jobSearchQuery(parseJobSearch({})), '')
  })
})
