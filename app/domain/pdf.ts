/**
 * The first bytes of every PDF file are "%PDF-". Checking them catches
 * files that were only renamed to .pdf, which the extension and the
 * browser's content type cannot.
 */
export function looksLikePdf(head: Uint8Array): boolean {
  const magic = [0x25, 0x50, 0x44, 0x46, 0x2d]
  if (head.length < magic.length) return false
  return magic.every((byte, index) => head[index] === byte)
}

/**
 * A file name that is safe to put in a Content-Disposition header and to
 * show back to people: no path, no control characters, ".pdf" at the end.
 */
export function cleanPdfName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"]/g, '')
    .replace(/\.pdf$/i, '')
    .trim()
    .slice(0, 120)
  return `${base || 'cv'}.pdf`
}
