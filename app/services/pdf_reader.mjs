/**
 * Reads the text of one PDF: the file comes in on stdin, JSON goes out on
 * stdout. Runs as a process of its own, started by app/services/cv_text.ts,
 * because the file comes from a stranger. Whatever it does to the parser, the
 * app around it goes on, and nothing of the app can be reached from here.
 *
 * Plain JavaScript, so it starts without the TypeScript loader; the build
 * copies it (`metaFiles` in adonisrc.ts).
 */

import { getDocumentProxy } from 'unpdf'

const [maxPages, maxItems, maxChars] = process.argv.slice(2).map(Number)

async function readStdin() {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return new Uint8Array(Buffer.concat(chunks))
}

/** Where a piece of text ends up on the page as it is shown, from the top left. */
function place(item, viewport) {
  const [a, b, c, d, e, f] = viewport.transform
  const [ta, tb, tc, td, x, y] = item.transform
  const across = { x: a * ta + c * tb, y: b * ta + d * tb }
  const up = { x: a * tc + c * td, y: b * tc + d * td }
  return {
    x: a * x + c * y + e,
    y: b * x + d * y + f,
    height: Math.hypot(up.x, up.y),
    // Text that runs up or down the page.
    turned: Math.abs(across.y) > Math.abs(across.x),
  }
}

async function read() {
  let pdf
  try {
    pdf = await getDocumentProxy(await readStdin(), {
      // Text needs neither pictures nor fonts drawn.
      useWasm: false,
      disableFontFace: true,
      stopAtErrors: false,
      verbosity: 0,
    })
  } catch (error) {
    return { error: error?.name === 'PasswordException' ? 'encrypted' : 'broken' }
  }

  const pages = []
  let items = 0
  let chars = 0
  let cut = pdf.numPages > maxPages
  for (let number = 1; number <= Math.min(pdf.numPages, maxPages); number++) {
    if (items >= maxItems || chars >= maxChars) {
      cut = true
      break
    }
    let content
    let viewport
    try {
      const page = await pdf.getPage(number)
      viewport = page.getViewport({ scale: 1 })
      content = await page.getTextContent()
      page.cleanup()
    } catch {
      // One bad page is no reason to lose the others.
      continue
    }
    const texts = []
    for (const item of content.items) {
      if (!item.str?.trim()) continue
      if (++items > maxItems || (chars += item.str.length) > maxChars) {
        cut = true
        break
      }
      texts.push({
        text: item.str,
        width: item.width,
        rightToLeft: item.dir === 'rtl',
        ...place(item, viewport),
      })
    }
    pages.push({ width: viewport.width, height: viewport.height, texts })
  }
  return { pages, pageCount: pdf.numPages, cut }
}

process.stdout.write(JSON.stringify(await read()), () => process.exit(0))
