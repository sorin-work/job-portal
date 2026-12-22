import { test } from '@japa/runner'
import { slugify, tagSlug } from '#domain/slug'

test.group('slugify', () => {
  test('lower case words joined by dashes', ({ assert }) => {
    assert.equal(slugify('Senior Backend Engineer (Go)'), 'senior-backend-engineer-go')
  })

  test('folds accents and keeps ampersands readable', ({ assert }) => {
    assert.equal(slugify('Zürich R&D Café'), 'zurich-r-and-d-cafe')
  })

  test('cuts long titles at a word edge without a trailing dash', ({ assert }) => {
    const slug = slugify('a'.repeat(10) + ' ' + 'b'.repeat(10), 12)
    assert.equal(slug, 'aaaaaaaaaa-b')
    assert.notMatch(slugify('word '.repeat(30), 20), /-$/)
  })

  test('never returns an empty slug', ({ assert }) => {
    assert.equal(slugify('!!!'), 'item')
  })
})

test.group('tagSlug', () => {
  test('spells out the symbols that tell languages apart', ({ assert }) => {
    assert.equal(tagSlug('C'), 'c')
    assert.equal(tagSlug('C++'), 'c-plus-plus')
    assert.equal(tagSlug('C#'), 'c-sharp')
  })

  test('other spellings stay one tag', ({ assert }) => {
    assert.equal(tagSlug('PostgreSQL'), tagSlug(' postgresql '))
    assert.equal(tagSlug('Node.js'), 'node-js')
  })
})
