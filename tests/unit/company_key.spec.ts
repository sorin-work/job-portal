import { test } from '@japa/runner'
import { companyKey, companyKeys, sameCompany, withoutLegalForm } from '#domain/company_key'

test.group('companyKey', () => {
  const same: Array<[string, string]> = [
    ['Meridian Bikes', 'MERIDIAN  BIKES B.V.'],
    ['Acme', 'Acme GmbH & Co. KG'],
    ['Acme', 'acme, Ltd.'],
    ['Acme', 'The Acme Company'],
    ['Acme Polska', 'Acme Polska Sp. z o.o.'],
    ['Carpat Retail', 'Carpat Retail S.R.L.'],
    ['Müller', 'Mueller AG'],
    ['Müller', 'Muller'],
    ['Søstrene', 'Sostrene A/S'.replace('/', '')],
    ['Larch & Stone Studio', 'Larch and Stone Studio'],
    ['O’Reilly', "O'Reilly"],
    ['Łódź Works', 'Lodz Works'],
  ]
  for (const [a, b] of same) {
    test(`${a} = ${b}`, ({ assert }) => assert.equal(companyKey(a), companyKey(b)))
  }

  test('a name made of endings keeps its first word', ({ assert }) => {
    assert.equal(companyKey('Limited'), 'limited')
    assert.equal(companyKey('The Group'), 'group')
    assert.equal(companyKey('日本電気'), '日本電気')
    assert.isNull(companyKey(' -- '))
  })

  test('the beginning of a name counts, part of a word does not', ({ assert }) => {
    assert.isTrue(sameCompany('google', 'google germany'))
    assert.isTrue(sameCompany('harbour analytics netherlands', 'harbour analytics'))
    assert.isFalse(sameCompany('deutsche bank', 'deutsche bahn'))
    assert.isFalse(sameCompany('go', 'google'))
  })

  test('a renamed company is still known by its slug', ({ assert }) => {
    assert.deepEqual(companyKeys({ name: 'Stealth Co', slug: 'meridian-bikes' }), [
      'stealth',
      'meridian bikes',
    ])
  })

  test('the legal form is left out as people do in a sentence', ({ assert }) => {
    assert.equal(withoutLegalForm('Meridian Bikes B.V.'), 'Meridian Bikes')
    assert.equal(withoutLegalForm('Acme GmbH & Co. KG'), 'Acme')
    assert.equal(withoutLegalForm('AG'), 'AG')
  })
})
