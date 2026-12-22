/** Comparing names that people, a CV and a model spell a little differently. */

/** Lower case without accents, for comparing words. */
export function fold(text: string) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/ł/g, 'l')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
}

/** Letters and digits of any script; "C++" and "C#" stay different from "C". */
export function words(text: string) {
  return (
    fold(text)
      .replace(/\+/g, 'plus')
      .replace(/#/g, 'sharp')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  )
}
