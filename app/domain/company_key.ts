/**
 * Comparing company names that people typed: "Meridian Bikes" on a profile
 * and "MERIDIAN BIKES B.V." on an employer account are the same company.
 *
 * The comparison is used to hide somebody from their employer, so in doubt
 * two names count as the same: missing one company is a smaller loss than
 * being found by the wrong one.
 */

/** Legal forms and fillers, left out at the end of a name. */
const ENDINGS = new Set(
  (
    'gmbh mbh ag kg kgaa ug ohg gbr ev eg se ltd limited llc llp lp plc inc incorporated corp ' +
    'corporation co company bv nv sa sas sarl sarls srl srls spa sl slu sro as asa ab oy oyj aps ' +
    'lda kft zrt nyrt doo dd ood ad sp z oo zoo pty pte pvt private group holding holdings and'
  ).split(' ')
)

// Letters that Unicode does not take apart into a base letter and an accent.
const LETTERS: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  đ: 'd',
  ł: 'l',
  ı: 'i',
}

/** Lower case words without accents, dots of abbreviations and symbols. */
function words(name: string) {
  return (
    name
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[ßæœøđłı]/g, (letter) => LETTERS[letter])
      // "B.V." and "S.r.l." are one word, "booking.com" is two.
      .replace(/(?<![\p{L}\p{N}])((?:\p{L}\.)+\p{L})(?![\p{L}\p{N}])/gu, (short) =>
        short.replaceAll('.', '')
      )
      .replace(/['’`´]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
      // "Müller" is also written "Mueller", so both become "muller".
      .map((word) => word.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u'))
  )
}

/**
 * What is compared instead of the name: words with a space between them.
 * Null for a name without a letter or digit, which matches nothing.
 */
export function companyKey(name: string): string | null {
  const parts = words(name)
  if (parts.length > 1 && parts[0] === 'the') parts.shift()
  while (parts.length > 1 && ENDINGS.has(parts.at(-1)!)) parts.pop()
  return parts.length ? parts.join(' ') : null
}

/** "Meridian Bikes B.V." as people write it in a sentence: "Meridian Bikes". */
export function withoutLegalForm(name: string) {
  const parts = name.trim().split(/\s+/)
  while (parts.length > 1 && words(parts.at(-1)!).every((word) => ENDINGS.has(word))) parts.pop()
  return parts.join(' ')
}

/**
 * The names a company goes by. The slug keeps the name it signed up with,
 * so renaming the company does not show it the people who hide from it.
 */
export function companyKeys(company: { name: string; slug: string }): string[] {
  const keys = [companyKey(company.name), companyKey(company.slug.replaceAll('-', ' '))]
  return [...new Set(keys.filter((key) => key !== null))]
}

/**
 * Whether two keys mean the same company: they are equal, or one is the
 * beginning of the other, as with "google" and "google germany". The search
 * asks the database the same question in app/services/talent_service.ts.
 */
export function sameCompany(a: string, b: string) {
  return a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `)
}
