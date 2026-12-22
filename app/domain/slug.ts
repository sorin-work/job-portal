/**
 * URL-friendly version of a title: lower case ASCII letters, digits and
 * single dashes. Accents are folded ("Zürich" becomes "zurich").
 */
export function slugify(text: string, maxLength = 80): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '')
  return slug || 'item'
}

/**
 * The slug of a tag, which decides whether two spellings are the same tag.
 * Spells out "+" and "#", or C, C++ and C# would be one and the same.
 */
export function tagSlug(name: string): string {
  return slugify(name.replace(/\+/g, ' plus ').replace(/#/g, ' sharp '), 40)
}
