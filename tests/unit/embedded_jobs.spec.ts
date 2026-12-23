import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { test } from '@japa/runner'
import {
  NOTES_KEPT,
  addNote,
  applyPath,
  companyRef,
  dropNote,
  fromSitePath,
  heightIn,
  parseTheme,
  readNotes,
  snippets,
} from '#domain/embedded_jobs'

const ORIGIN = 'https://jobs.example.com'

test.group('Code for the company’s site', () => {
  test('names the company by number and slug, and the dark version', ({ assert }) => {
    const ref = companyRef({ id: 12, slug: 'acme' })
    const light = snippets(ORIGIN, ref, 'light')
    const dark = snippets(ORIGIN, ref, 'dark')

    assert.include(light.script, `src="${ORIGIN}/embed/jobs.js" data-company="12-acme"></script>`)
    assert.include(light.script, `<a href="${ORIGIN}/embed/12-acme">`)
    assert.notInclude(light.script, 'theme')
    assert.include(dark.script, 'data-company="12-acme" data-theme="dark"></script>')
    assert.include(light.frame, `src="${ORIGIN}/embed/12-acme"`)
    assert.include(dark.frame, `src="${ORIGIN}/embed/12-acme?theme=dark"`)
    // Styles in attributes and handlers are what strict policies drop first.
    assert.notMatch(light.frame + light.script, /style=|\son\w+=/)
    assert.equal(light.json, `${ORIGIN}/embed/12-acme/jobs.json`)
  })

  test('any other theme is the light one', ({ assert }) => {
    assert.equal(parseTheme('dark'), 'dark')
    for (const value of [undefined, 'light', 'DARK', ['dark'], '"><script>']) {
      assert.equal(parseTheme(value), 'light')
    }
  })

  test('reads a height and nothing else out of a message', ({ assert }) => {
    assert.equal(heightIn({ jobPortalHeight: 312.2 }), 313)
    assert.equal(heightIn({ jobPortalHeight: 1e9 }), 20_000)
    for (const message of [null, undefined, 'x', 5, {}, { jobPortalHeight: '100px' }]) {
      assert.isNull(heightIn(message))
    }
    assert.isNull(heightIn({ jobPortalHeight: 0 }))
    assert.isNull(heightIn({ jobPortalHeight: Number.NaN }))
  })
})

test.group('Where somebody came from', () => {
  test('the address of the advert says it, and "Apply now" passes it on', ({ assert }) => {
    const path = '/jobs/4-baker'
    assert.equal(applyPath(path, fromSitePath(path)), `${path}/apply/from-site`)
    assert.equal(applyPath(path, `${path}?a=1&via=site`), `${path}/apply/from-site`)
    for (const url of [path, `${path}?via=sites`, `${path}?xvia=site`, `${path}?q=via`]) {
      assert.equal(applyPath(path, url), `${path}/apply`)
    }
  })

  test('the last few adverts are kept, each once', ({ assert }) => {
    let notes: number[] = []
    for (let id = 1; id <= NOTES_KEPT + 2; id++) notes = addNote(notes, id)
    assert.lengthOf(notes, NOTES_KEPT)
    assert.equal(notes[0], 3)
    assert.deepEqual(addNote([1, 2, 3], 1), [2, 3, 1])
    assert.deepEqual(dropNote([1, 2, 3], 2), [1, 3])
    assert.deepEqual(readNotes(undefined), [])
    assert.deepEqual(readNotes([1, 'x', null]), [1])
  })
})

/** As much of a page as the script touches. */
function strangersPage(attributes: Record<string, string>, linkHref: string | null) {
  const listeners: Array<(event: unknown) => void> = []
  const inserted: any[] = []
  const link = linkHref === null ? null : { href: linkHref, gone: false, remove() {} }
  if (link) link.remove = () => void (link.gone = true)
  const script = {
    src: `${ORIGIN}/embed/jobs.js`,
    getAttribute: (name: string) => attributes[name] ?? null,
    previousElementSibling: link,
    parentNode: { insertBefore: (node: unknown) => inserted.push(node) },
  }
  const context: Record<string, unknown> = {
    URL,
    document: {
      currentScript: script,
      createElement: (tag: string) => ({ tag, style: {}, contentWindow: {} }),
    },
    window: {
      addEventListener: (_: string, listener: (event: unknown) => void) => listeners.push(listener),
    },
  }
  return {
    context,
    inserted,
    link,
    say: (event: unknown) => listeners.forEach((one) => one(event)),
  }
}

test.group('The script on somebody else’s page', () => {
  const load = () => readFile(new URL('../../resources/embed/jobs.js', import.meta.url), 'utf8')

  test('is tiny and leaves no globals', async ({ assert }) => {
    const code = await load()
    assert.isBelow(code.length, 1500)
    assert.notMatch(code, /innerHTML|insertAdjacentHTML|document\.write|eval\(|cookie|Storage/)

    const page = strangersPage({ 'data-company': '12-acme' }, null)
    const before = Object.keys(page.context)
    runInNewContext(code, page.context)
    assert.sameMembers(Object.keys(page.context), before)
  })

  test('adds a frame and swaps the link for it when the frame has answered', async ({ assert }) => {
    const page = strangersPage(
      { 'data-company': '12-acme', 'data-theme': 'dark' },
      `${ORIGIN}/embed/12-acme`
    )
    runInNewContext(await load(), page.context)
    const [frame] = page.inserted
    assert.equal(frame.tag, 'iframe')
    assert.equal(frame.src, `${ORIGIN}/embed/12-acme?theme=dark`)
    assert.equal(frame.title, 'Open jobs')

    // Not from the frame, or not a height.
    page.say({ source: {}, data: { jobPortalHeight: 100 } })
    page.say({ source: frame.contentWindow, data: { jobPortalHeight: '100px;color:red' } })
    page.say({ source: frame.contentWindow, data: null })
    assert.isUndefined(frame.style.height)
    assert.isFalse(page.link!.gone)

    page.say({ source: frame.contentWindow, data: { jobPortalHeight: 100.4 } })
    assert.equal(frame.style.height, '101px')
    assert.isTrue(page.link!.gone)
  })

  test('leaves other links alone, and does nothing without a company', async ({ assert }) => {
    const code = await load()
    const page = strangersPage({ 'data-company': '12-acme' }, 'https://acme.example/contact')
    runInNewContext(code, page.context)
    page.say({ source: page.inserted[0].contentWindow, data: { jobPortalHeight: 100 } })
    assert.isFalse(page.link!.gone)

    const without = strangersPage({}, null)
    runInNewContext(code, without.context)
    assert.lengthOf(without.inserted, 0)
  })
})
