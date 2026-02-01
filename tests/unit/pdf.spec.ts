import { test } from '@japa/runner'
import { cleanPdfName, looksLikePdf } from '#domain/pdf'

test.group('looksLikePdf', () => {
  test('accepts the pdf header', ({ assert }) => {
    assert.isTrue(looksLikePdf(Buffer.from('%PDF-1.7\n')))
  })

  test('refuses other files and short input', ({ assert }) => {
    assert.isFalse(looksLikePdf(Buffer.from('PK\u0003\u0004')))
    assert.isFalse(looksLikePdf(Buffer.from('<html>')))
    assert.isFalse(looksLikePdf(Buffer.from('%PD')))
  })
})

test.group('cleanPdfName', () => {
  test('drops paths and quotes and keeps one extension', ({ assert }) => {
    assert.equal(cleanPdfName('../../etc/"cv".PDF'), 'cv.pdf')
    assert.equal(cleanPdfName('C:\\Users\\ana\\Ana Pop CV.pdf'), 'Ana Pop CV.pdf')
  })

  test('falls back to cv.pdf', ({ assert }) => {
    assert.equal(cleanPdfName('.pdf'), 'cv.pdf')
  })
})
