import { test } from '@japa/runner'
import { markdownToText, renderMarkdown } from '#domain/markdown'

test.group('renderMarkdown', () => {
  test('renders the usual formatting', ({ assert }) => {
    const html = renderMarkdown('## About\n\nWe **ship** often.\n\n- Go\n- Postgres')
    assert.include(html, '<h2>About</h2>')
    assert.include(html, '<strong>ship</strong>')
    assert.include(html, '<li>Go</li>')
  })

  test('drops scripts, event handlers and raw html', ({ assert }) => {
    const html = renderMarkdown(
      'Hi <script>alert(1)</script><img src=x onerror="alert(2)"> <b onclick="x()">b</b>'
    )
    assert.notInclude(html, '<script')
    assert.notInclude(html, 'onerror')
    assert.notInclude(html, 'onclick')
    assert.notInclude(html, '<img')
  })

  test('refuses javascript links and marks the others nofollow', ({ assert }) => {
    const html = renderMarkdown('[a](javascript:alert(1)) [b](https://example.com)')
    assert.notInclude(html, 'javascript:')
    assert.include(html, 'href="https://example.com" rel="nofollow noopener" target="_blank"')
  })

  test('turns a top level heading into h2', ({ assert }) => {
    assert.include(renderMarkdown('# Title'), '<h2>Title</h2>')
  })
})

test.group('markdownToText', () => {
  test('strips formatting and shortens at a word', ({ assert }) => {
    const text = markdownToText('## Role\n\nYou will **build** & run the *payments* service.', 30)
    assert.equal(text, 'Role You will build & run the…')
  })
})
