import { marked } from 'marked'
import sanitizeHtml from 'sanitize-html'

/**
 * Job descriptions are written in Markdown by employers and shown to
 * everyone, so the HTML is sanitised after rendering: a small allow list of
 * tags, links only to http, https and mailto, and every link opens with
 * rel="nofollow noopener". Headings start at h2 because the job title is the
 * page's h1. Raw HTML in the source is dropped, not escaped into view.
 */
export function renderMarkdown(source: string): string {
  const html = marked.parse(source, { async: false, gfm: true, breaks: false }) as string

  return sanitizeHtml(html, {
    allowedTags: [
      'p',
      'br',
      'strong',
      'em',
      'ul',
      'ol',
      'li',
      'a',
      'h2',
      'h3',
      'h4',
      'blockquote',
      'code',
      'pre',
      'hr',
    ],
    allowedAttributes: { a: ['href', 'rel', 'target'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    disallowedTagsMode: 'discard',
    transformTags: {
      h1: 'h2',
      h5: 'h4',
      h6: 'h4',
      a: (tagName, attribs) => ({
        tagName,
        attribs: { href: attribs.href ?? '', rel: 'nofollow noopener', target: '_blank' },
      }),
    },
  })
}

/**
 * Plain text for meta descriptions and email digests.
 */
export function markdownToText(source: string, maxLength = 200): string {
  const text = sanitizeHtml(marked.parse(source, { async: false }) as string, {
    allowedTags: [],
    allowedAttributes: {},
  })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= maxLength) return text
  const cut = text.slice(0, maxLength - 1)
  if (text[maxLength - 1] === ' ') return cut + '…'
  const space = cut.lastIndexOf(' ')
  return (space > maxLength / 2 ? cut.slice(0, space) : cut) + '…'
}
