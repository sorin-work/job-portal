import { test } from '@japa/runner'
import { hasReadableText, readPages, withoutPrivateDetails, type PdfText } from '#domain/cv_text'

/** Lines at 10 points with 15 between them; each piece is `[x, text]`. */
function page(lines: Array<Array<[x: number, text: string]>>, options: Partial<PdfText> = {}) {
  const texts = lines.flatMap((line, row) =>
    line.map(([x, text]) => ({
      text,
      x,
      y: 50 + row * 15,
      width: text.length * 5,
      height: 10,
      rightToLeft: false,
      turned: false,
      ...options,
    }))
  )
  return { width: 600, height: 800, texts }
}

test.group('Text of a CV', () => {
  test('pieces of a line become words again', ({ assert }) => {
    const text = readPages([
      page([
        [
          [50, 'Pro'],
          [65, 'fi'],
          [75, 'le'],
          [90, 'text'],
        ],
      ]),
    ])
    assert.equal(text, 'Profile text')
  })

  test('two columns are read one after the other, though drawn line by line', ({ assert }) => {
    const left = ['Contact', 'Leeds', 'Skills', 'Kubernetes', 'Terraform', 'Python']
    const right = ['Experience', 'Engineer', 'Copperfield', '2019 - 2021', 'Payments', 'Alerts']
    const text = readPages([
      page([
        [[50, 'Nadia Whitcombe, engineer for payment systems in the north of England']],
        ...left.map((word, i): Array<[number, string]> => [
          [50, word],
          [250, right[i]],
        ]),
        [[50, 'References and certificates are available when you ask for them, as always']],
      ]),
    ])
    const lines = text.split('\n').filter(Boolean)
    assert.deepEqual(lines.slice(1, -1), [...left, ...right])
    assert.match(lines[0], /^Nadia/)
    assert.match(lines.at(-1)!, /^References/)
  })

  test('dates next to jobs stay with their jobs', ({ assert }) => {
    const jobs: Array<[string, string]> = [
      ['03/2021 - present', 'Engineer, Copperfield'],
      ['', 'Moved services to Kubernetes'],
      ['2017 - 2021', 'Engineer, Northgate'],
      ['', 'Built the monitoring'],
      ['2015 - 2017', 'Administrator, Halden'],
      ['Sept 2013 - 2015', 'Helper, Orchard'],
      ['2012 - 2013', 'Intern, Orchard'],
    ]
    const text = readPages([
      page(
        jobs.map(([dates, job]) => [
          ...(dates ? [[50, dates] as [number, string]] : []),
          [250, job] as [number, string],
        ])
      ),
    ])
    assert.include(text, '03/2021 - present  Engineer, Copperfield')
    assert.include(text, '2015 - 2017  Administrator, Halden')
  })

  test('text that nobody sees is left out', ({ assert }) => {
    const visible = page([[[50, 'Visible']]])
    visible.texts.push(
      ...page([[[50, 'one point tall']]], { height: 1 }).texts,
      ...page([[[-900, 'next to the page']]]).texts,
      ...page([[[50, 'below the page']]], { y: 2000 }).texts
    )
    assert.equal(readPages([visible]), 'Visible')
  })

  test('right to left is read from the right', ({ assert }) => {
    const text = readPages([
      page(
        [
          [
            [50, 'שני'],
            [68, 'ראשון'],
          ],
        ],
        { rightToLeft: true }
      ),
    ])
    assert.equal(text, 'ראשון שני')
  })

  test('a scan is not enough to read', ({ assert }) => {
    assert.isFalse(hasReadableText(''))
    assert.isFalse(hasReadableText('Scanned with a phone 12.03.2021 14:22 page 1 of 1'))
    assert.isTrue(hasReadableText('Data engineer at Carpat Retail, Bucharest. '.repeat(4)))
  })

  test('takes out {0}')
    .with([
      ['Date of birth: 14 June 1991'],
      ['Nationality: British'],
      ['Geburtsdatum: 03.09.1988'],
      ['Geburtsdatum\n03.09.1988'],
      ['Familienstand: ledig'],
      ['Staatsangehörigkeit: deutsch'],
      ['Date de naissance : 3 mai 1990'],
      ['Estado civil: soltera'],
      ['Дата рождения: 01.02.1990'],
      ['Gender: female'],
      ['Age: 34'],
      ['Married with two children.'],
      ['Ich bin 34 Jahre alt und verheiratet.'],
    ])
    .run(({ assert }, [line]) => {
      const text = withoutPrivateDetails(`Köln\n${line}\n\nSkills\nJava 17`)
      assert.equal(text.replace(/\n+/g, '\n'), 'Köln\nSkills\nJava 17')
    })

  test('keeps the rest of a line, and what only sounds alike', ({ assert }) => {
    assert.equal(
      withoutPrivateDetails('Leeds | Nationality: British | nadia@example.com').replace(
        /\s+/g,
        ' '
      ),
      'Leeds | nadia@example.com'
    )
    for (const text of [
      'Single sign-on for a digital citizen portal',
      'Agent-based tests, management of teams',
      'I run payments. Nine years of experience',
      'Worked with children in a summer camp',
      'Alter Markt 5, Köln',
    ]) {
      assert.equal(withoutPrivateDetails(text), text)
    }
  })
})
