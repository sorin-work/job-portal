import { test } from '@japa/runner'
import { renderMarkdown } from '#domain/markdown'
import {
  OFFER_EXAMPLES,
  OFFER_PLACEHOLDERS,
  addDays,
  describeTerms,
  expiryOf,
  fillPlaceholders,
  formatAmount,
  formatOfferPay,
  moveWithOffer,
  offerState,
  parseAmount,
  placeholderProblem,
  placeholderValues,
  reminderDue,
  termsProblems,
  type OfferTerms,
} from '#domain/offer'
import { findGaps } from '#domain/advert_gaps'
import { signingFromConfig } from '#services/signing/registry'

const terms: OfferTerms = {
  role: 'Backend Developer',
  kind: 'employee',
  pay: { cents: 6_000_000, currency: 'EUR', period: 'year' },
  hoursPerWeek: 37.5,
  startDate: '2027-03-01',
  endDate: null,
  validUntil: '2027-01-05',
}
const people = { candidate: 'Kim Candidate', company: 'Acme', sender: 'Olga Owner' }
const render = (text: string, values = placeholderValues(terms, people, '2027-01-01')) =>
  fillPlaceholders(renderMarkdown(text), values)

test.group('Offer terms', () => {
  test('pay is kept in hundredths and shown with them only when there are some', ({ assert }) => {
    assert.equal(parseAmount('42.50'), 4250)
    assert.equal(parseAmount(' 42.5 '), 4250)
    assert.equal(parseAmount('0.07'), 7)
    assert.equal(parseAmount('60000'), 6_000_000)
    for (const typed of ['', '60,000', '1e5', '-5', '42.505', '.5', '60 000', 'abc']) {
      assert.isNull(parseAmount(typed), typed)
    }
    assert.equal(formatAmount(4250), '42.50')
    assert.equal(formatAmount(6_000_000), '60000')
    assert.equal(formatOfferPay(terms.pay), '€60,000 per year')
    assert.equal(
      formatOfferPay({ cents: 4250, currency: 'EUR', period: 'hour' }),
      '€42.50 per hour'
    )
  })

  test('hours are the most for a contractor and the agreed ones for an employee', ({ assert }) => {
    const hours = (kind: OfferTerms['kind']) =>
      describeTerms({ ...terms, kind }).find((row) => row.label === 'Hours per week')!.value
    assert.equal(hours('employee'), '37.5')
    assert.equal(hours('contractor'), 'Up to 37.5')
  })

  test('dates that make no sense are named by field', ({ assert }) => {
    const today = '2027-01-01'
    assert.deepEqual(termsProblems(terms, today), {})
    assert.deepEqual(termsProblems({ ...terms, validUntil: today }, today), {})
    assert.sameMembers(Object.keys(termsProblems({ ...terms, startDate: '2026-12-31' }, today)), [
      'startDate',
      'validUntil',
    ])
    assert.sameMembers(Object.keys(termsProblems({ ...terms, endDate: '2027-02-28' }, today)), [
      'endDate',
    ])
    assert.sameMembers(Object.keys(termsProblems({ ...terms, validUntil: '2026-12-31' }, today)), [
      'validUntil',
    ])
    assert.sameMembers(Object.keys(termsProblems({ ...terms, validUntil: '2027-03-02' }, today)), [
      'validUntil',
    ])
    const far = { startDate: '2027-12-01', endDate: null, validUntil: addDays(today, 91) }
    assert.sameMembers(Object.keys(termsProblems(far, today)), ['validUntil'])
    assert.sameMembers(Object.keys(termsProblems({ ...terms, startDate: '2030-01-01' }, today)), [
      'startDate',
    ])
  })
})

test.group('Offer text', () => {
  test('the placeholders are filled in', ({ assert }) => {
    const html = render(
      'Dear {{candidate}}, **{{ role }}** at {{company}} for {{pay}}, {{hours}} hours, from {{start_date}} to {{end_date}}. {{kind}}, {{valid_until}}, {{today}}, {{sender}}'
    )
    assert.equal(
      html.trim(),
      '<p>Dear Kim Candidate, <strong>Backend Developer</strong> at Acme for €60,000 per year, 37.5 hours, from 1 March 2027 to no end date. employee, 5 January 2027, 1 January 2027, Olga Owner</p>'
    )
  })

  test('names are text, whatever they contain', ({ assert }) => {
    const nasty = '<img src=x onerror=alert(1)> **bold** {{pay}} [a](javascript:x) "$&'
    const values = placeholderValues(terms, { ...people, candidate: nasty })
    const html = render('Dear {{candidate}}', values)
    assert.notInclude(html, '<img')
    assert.notInclude(html, '<strong>')
    assert.notInclude(html, '€')
    assert.notInclude(html, '<a')
    assert.include(html, '&lt;img src=x onerror=alert(1)&gt; **bold** {{pay}}')
    assert.include(html, '&quot;$&amp;')
  })

  test('a placeholder cannot become the address of a link', ({ assert }) => {
    const values = placeholderValues(terms, { ...people, company: 'javascript:alert(1)' })
    for (const text of ['[x]({{company}})', '<a href="{{company}}">x</a>', '[x](<{{company}}>)']) {
      assert.notMatch(render(text, values), /href="\s*javascript/i, text)
    }
  })

  test('templates are data and not code', ({ assert }) => {
    for (const text of [
      '{{ 1 + 1 }}',
      '{{ candidate.email }}',
      '{{constructor}}',
      '{{candidate',
      'pay}}',
      '{{}}',
    ]) {
      assert.isNotNull(placeholderProblem(text), text)
    }
    assert.include(placeholderProblem('{{salary}} {{bonus}}')!, '{{salary}}, {{bonus}}')
    assert.isNull(
      placeholderProblem(
        Object.keys(OFFER_PLACEHOLDERS)
          .map((n) => `{{${n}}}`)
          .join()
      )
    )
    assert.include(render('{{{candidate}}}'), '{Kim Candidate}')
    // What Edge or a script would do stays text, or is dropped.
    assert.include(render('@include("x")'), '@include(')
    assert.notInclude(render('<script>alert(1)</script>ok'), '<script')
  })

  test('the examples can be used, once their gaps are filled in', ({ assert }) => {
    for (const text of Object.values(OFFER_EXAMPLES)) {
      assert.isNull(placeholderProblem(text))
      assert.lengthOf(findGaps(text), 3)
    }
  })
})

test.group('The life of an offer', () => {
  const at = (iso: string) => new Date(iso)

  test('it holds until the day is over everywhere on earth', ({ assert }) => {
    const expiresAt = expiryOf('2027-01-05')
    // Midnight after the 5th on Baker Island, twelve hours behind UTC.
    assert.equal(expiresAt.toISOString(), '2027-01-06T12:00:00.000Z')
    const offer = { status: 'sent' as const, expiresAt, onHold: false }
    assert.equal(offerState(offer, at('2027-01-06T11:59:59.999Z')), 'open')
    assert.equal(offerState(offer, at('2027-01-06T12:00:00.000Z')), 'expired')
  })

  test('an answer outlives the date, and a hold does not stop the clock', ({ assert }) => {
    const late = at('2028-01-01T00:00:00Z')
    const expiresAt = expiryOf('2027-01-05')
    assert.equal(offerState({ status: 'accepted', expiresAt, onHold: true }, late), 'accepted')
    assert.equal(offerState({ status: 'sent', expiresAt, onHold: true }, late), 'expired')
    const early = at('2027-01-01T00:00:00Z')
    assert.equal(offerState({ status: 'sent', expiresAt, onHold: true }, early), 'hold')
    assert.equal(offerState({ status: 'draft', expiresAt: null, onHold: true }, early), 'draft')
  })

  test('moves: free without an offer, tied to it while one is out', ({ assert }) => {
    for (const to of ['new', 'reviewing', 'interview', 'offer', 'hired', 'rejected'] as const) {
      assert.deepEqual(moveWithOffer(null, to), { withdraw: false })
      assert.equal('refused' in moveWithOffer('open', to), to !== 'rejected', `open to ${to}`)
      assert.equal('refused' in moveWithOffer('accepted', to), to !== 'hired', `accepted to ${to}`)
    }
    assert.deepEqual(moveWithOffer('open', 'rejected'), { withdraw: true })
  })

  test('one reminder in the last two days, none for a short offer', ({ assert }) => {
    const expiresAt = at('2027-01-10T12:00:00Z')
    const offer = { sentAt: at('2027-01-01T12:00:00Z'), expiresAt, remindedAt: null }
    assert.isFalse(reminderDue(offer, at('2027-01-08T11:59:00Z')))
    assert.isTrue(reminderDue(offer, at('2027-01-08T12:00:00Z')))
    assert.isFalse(reminderDue(offer, expiresAt))
    assert.isFalse(reminderDue({ ...offer, remindedAt: offer.sentAt }, at('2027-01-09T00:00:00Z')))
    const short = { ...offer, sentAt: at('2027-01-07T12:00:00Z') }
    assert.isFalse(reminderDue(short, at('2027-01-09T00:00:00Z')))
  })
})

test.group('The signing provider', () => {
  test('only what the app knows, and the test provider never in production', ({ assert }) => {
    assert.isNull(signingFromConfig({ name: undefined, inProduction: true }))
    assert.isNull(signingFromConfig({ name: '', inProduction: true }))
    assert.equal(signingFromConfig({ name: 'mock', inProduction: false })!.name, 'mock')
    assert.throws(() => signingFromConfig({ name: 'mock', inProduction: true }), /development/)
    assert.throws(
      () => signingFromConfig({ name: 'constructor', inProduction: false }),
      /known are/
    )
  })
})
