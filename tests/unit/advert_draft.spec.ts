import { test } from '@japa/runner'
import { tidyDraft } from '#domain/advert_draft'
import { offersFrom, takeDraft, type AdvertForm } from '#domain/advert_form'
import { findGaps } from '#domain/advert_gaps'
import { jobValidator } from '#validators/job'

const NOTES = `Backend developer, Rotterdam, hybrid, two days in the office
TypeScript and PostgreSQL. A team of 8.
65-80k EUR per year. More on https://harbour.example/jobs`

const answer = (overrides: Record<string, unknown> = {}) => ({
  title: 'Backend Developer',
  description: 'You build our booking platform with TypeScript in a team of 8.',
  tags: ['TypeScript', 'PostgreSQL'],
  seniority: 'senior',
  location: 'Rotterdam',
  remotePolicy: 'hybrid',
  employmentType: 'full_time',
  salary: { min: 65000, max: 80000 },
  questions: [{ prompt: 'What did you build last?', kind: 'text', required: true }],
  ...overrides,
})

const draft = (overrides: Record<string, unknown> = {}, notes = NOTES) =>
  tidyDraft(answer(overrides), notes)!

const describe = (text: string, notes = NOTES) =>
  draft({ description: `You will work with us every day. ${text}` }, notes).description.replace(
    'You will work with us every day. ',
    ''
  )

test.group('tidyDraft', () => {
  test('keeps what fits', ({ assert }) => {
    assert.deepEqual(draft(), {
      title: 'Backend Developer',
      description: 'You build our booking platform with TypeScript in a team of 8.',
      tags: ['TypeScript', 'PostgreSQL'],
      seniority: 'senior',
      location: 'Rotterdam',
      remotePolicy: 'hybrid',
      // The notes do not say so.
      employmentType: null,
      salary: { min: 65000, max: 80000, currency: 'EUR', period: 'year' },
      questions: [{ prompt: 'What did you build last?', kind: 'text', required: true }],
      notStated: [],
    })
  })

  test('repairs or drops what does not, and the rest survives', async ({ assert }) => {
    const result = draft({
      title: `# **${'Very '.repeat(40)}long title**`,
      tags: ['TypeScript, Node.js', '#typescript', 'x'.repeat(50), '[tool]', 7, ...'abcdefghij'],
      seniority: 'Mid level',
      location: 'Rotterdam, Netherlands',
      remotePolicy: 'sometimes',
      questions: [
        'Why this job?',
        { prompt: 'Can you be in Rotterdam?', kind: 'boolean' },
        { prompt: 'Why this job?' },
        { prompt: 'x' },
        { prompt: 'y'.repeat(301) },
        null,
        'Three?',
        'Four?',
        'Five?',
        'Six?',
      ],
    })
    assert.isAtMost(result.title!.length, 140)
    assert.notInclude(result.title!, '*')
    assert.deepEqual(result.tags.slice(0, 3), ['TypeScript', 'Node.js', 'a'])
    assert.lengthOf(result.tags, 8)
    assert.equal(result.seniority, 'mid')
    assert.equal(result.location, 'Rotterdam')
    assert.isNull(result.remotePolicy)
    assert.deepEqual(
      result.questions.map((question) => [question.prompt, question.kind]),
      [
        ['Why this job?', 'text'],
        ['Can you be in Rotterdam?', 'yes_no'],
        ['Three?', 'text'],
        ['Four?', 'text'],
        ['Five?', 'text'],
      ]
    )

    const form = takeDraft(BLANK, result, [
      'title',
      'description',
      'tags',
      'seniority',
      'questions',
    ])
    await jobValidator.validate({
      ...form,
      tags: form.tags.split(', '),
      salaryMin: undefined,
      salaryMax: undefined,
    })
  })

  test('an answer of the wrong types is still a draft', ({ assert }) => {
    const result = draft({
      title: 5,
      tags: null,
      seniority: ['senior'],
      location: {},
      remotePolicy: 1,
      employmentType: undefined,
      salary: 'lots',
      questions: 'none',
    })
    assert.isNull(result.title)
    assert.deepEqual(result.tags, [])
    assert.deepEqual(result.questions, [])
    assert.isNull(result.seniority)
  })

  test('no description, no draft', ({ assert }) => {
    assert.isNull(tidyDraft(answer({ description: '<b></b><script>alert(1)</script>' }), NOTES))
  })

  test('the salary comes from the notes and from nowhere else', ({ assert }) => {
    const none = draft({ salary: { min: 90000, max: 99000, currency: 'EUR' } }, 'Baker, Leeds')
    assert.isNull(none.salary)
    assert.deepEqual(none.notStated, ['salary', 'location'])

    assert.equal(draft({ salary: { min: 90000, max: 99000 } }).salary!.max, 80000)

    const two = 'Junior: 40-50k EUR\nSenior: 65-80k EUR'
    assert.equal(draft({ salary: { min: 40000, max: 50000 } }, two).salary!.min, 40000)
    assert.isNull(draft({ salary: null }, two).salary)
    assert.isNull(draft({ salary: { min: 40000, max: 80000 } }, two).salary)
  })

  test('a place that is not in the notes is left out', ({ assert }) => {
    assert.isNull(draft({ location: 'Berlin' }).location)
    assert.isNull(draft({ location: 'Rotter' }).location)
  })

  test('made-up figures become gaps', ({ assert }) => {
    assert.equal(
      describe('We pay €90,000 per year.', 'A job in a shop'),
      'We pay [salary range] per year.'
    )
    assert.equal(describe('A bonus of €5,000.'), 'A bonus of [amount].')
    assert.equal(describe('Pay: $65,000 to $80,000.'), 'Pay: [amount].')
    assert.equal(describe('You get 30 days of holiday.'), 'You get [number] days of holiday.')
    assert.equal(
      describe('5+ years with a team of 12.'),
      '[number]+ years with a team of [number].'
    )
    assert.equal(describe('We exist since 2012.'), 'We exist since [year].')
  })

  test('figures from the notes stay', ({ assert }) => {
    for (const text of [
      'Pay: €65,000 to €80,000 per year.',
      '65-80k EUR',
      '2 days in the office, a team of 8.',
      '24/7 on call, 100% yours, ISO 27001 and Java 17.',
    ]) {
      assert.equal(describe(text), text)
    }
  })

  test('HTML, images and made-up links are removed', ({ assert }) => {
    assert.equal(describe('<b>Hi</b> <img src=x onerror=alert(1)>there'), 'Hi there')
    assert.equal(describe('![logo](https://evil.example/x.png)Hello'), 'Hello')
    assert.equal(describe('[Apply](https://evil.example)'), 'Apply')
    assert.equal(describe('[Apply](javascript:alert(1))'), 'Apply')
    assert.equal(
      describe('[Our site](https://harbour.example/jobs)'),
      '[Our site](https://harbour.example/jobs)'
    )
    assert.equal(
      describe('Mail jobs@evil.example or see https://evil.example/x'),
      'Mail [fill in: email address] or see [fill in: link]'
    )
  })

  test('the title is not repeated and headings start below it', ({ assert }) => {
    const { description } = draft({
      description: '# Backend Developer\n\n# The role\n\nYou build our booking platform.',
    })
    assert.equal(description, '## The role\n\nYou build our booking platform.')
  })

  test('every placeholder of a model can be found afterwards: {$self}')
    .with([
      '[Salary Range]',
      '[SALARY]\nWe pay well',
      '[Benefits]\n- fruit',
      '[salary range]: per year',
      '[salary range](negotiable)',
      '[Gehaltsspanne]',
      '[number of vacation weeks]',
      '[Stadt][Land]',
      'Ref[number]',
      'Now![link to apply]',
      '\\[location\\]',
      '`[location]`',
      '```\n[location]\n```',
      '{{salary range}}',
      '{salary range}',
      '<salary range>',
      '[e.g. 5 years]',
      '**[Tools]**',
    ])
    .run(({ assert }, text) => {
      assert.isNotEmpty(findGaps(describe(text)), describe(text))
      assert.isNotEmpty(findGaps(describe(`\n\n${text}`)), describe(`\n\n${text}`))
    })

  test('brackets that are no placeholders stay', ({ assert }) => {
    for (const text of ['Developer [m/f/d]', '[remote]', '- [x] done', 'see [1]']) {
      assert.equal(describe(text), text)
      assert.isEmpty(findGaps(describe(text)))
    }
  })
})

const BLANK: AdvertForm = {
  title: '',
  description: '',
  location: '',
  remotePolicy: 'onsite',
  employmentType: 'full_time',
  seniority: 'mid',
  salaryMin: '',
  salaryMax: '',
  salaryCurrency: 'EUR',
  salaryPeriod: 'year',
  tags: '',
  questions: [],
}

test.group('A draft and the form', () => {
  test('an untouched form has nothing to replace', ({ assert }) => {
    const offers = offersFrom(BLANK, draft(), BLANK)
    assert.isTrue(offers.every((offer) => offer.current === null))

    const form = takeDraft(
      BLANK,
      draft(),
      offers.map((offer) => offer.field)
    )
    assert.deepEqual(form, {
      ...BLANK,
      title: 'Backend Developer',
      description: draft().description,
      location: 'Rotterdam',
      remotePolicy: 'hybrid',
      seniority: 'senior',
      salaryMin: '65000',
      salaryMax: '80000',
      tags: 'TypeScript, PostgreSQL',
      questions: draft().questions,
    })
  })

  test('what somebody wrote is shown and only replaced when chosen', ({ assert }) => {
    const mine = { ...BLANK, title: 'My title', salaryMin: '50000', seniority: 'lead' }
    const offers = offersFrom(mine, draft(), BLANK)
    const current = Object.fromEntries(offers.map((offer) => [offer.field, offer.current]))
    assert.equal(current.title, 'My title')
    assert.equal(current.salary, 'From €50,000 per year')
    assert.equal(current.seniority, 'Lead')
    assert.isNull(current.description)
    assert.isNull(current.remotePolicy)

    const form = takeDraft(mine, draft(), ['description'])
    assert.equal(form.title, 'My title')
    assert.equal(form.salaryMin, '50000')
    assert.equal(form.description, draft().description)
  })

  test('the options of a saved advert count as chosen', ({ assert }) => {
    const offer = offersFrom(BLANK, draft()).find(({ field }) => field === 'remotePolicy')!
    assert.equal(offer.current, 'On site')
  })

  test('tags and questions are added, up to the limits of the form', ({ assert }) => {
    const form = {
      ...BLANK,
      tags: 'typescript, a, b, c, d, e, f',
      questions: Array.from({ length: 10 }, (_, i) => ({
        id: i + 1,
        prompt: `Question ${i}`,
        kind: 'text' as const,
        required: true,
      })),
    }
    const next = takeDraft(form, draft(), ['tags', 'questions'])
    assert.equal(next.tags, 'typescript, a, b, c, d, e, f, PostgreSQL')
    assert.deepEqual(next.questions, form.questions)
    assert.notInclude(
      offersFrom(form, draft()).map((offer) => offer.field),
      'questions'
    )
  })

  test('nothing to offer when the form says the same', ({ assert }) => {
    const all = offersFrom(BLANK, draft(), BLANK).map((offer) => offer.field)
    assert.deepEqual(offersFrom(takeDraft(BLANK, draft(), all), draft()), [])
  })
})
