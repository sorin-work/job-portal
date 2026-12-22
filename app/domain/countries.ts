/** ISO 3166 codes. The names come from the runtime. */
export const COUNTRY_CODES = (
  'AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS ' +
  'BT BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG ' +
  'EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT ' +
  'HU ID IE IL IM IN IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS ' +
  'LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG ' +
  'NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD ' +
  'SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
  'UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' ')

const names = new Intl.DisplayNames('en', { type: 'region' })

export function countryName(code: string) {
  return names.of(code) ?? code
}

const ALIASES: Record<string, string> = {
  'uk': 'GB',
  'great britain': 'GB',
  'england': 'GB',
  'scotland': 'GB',
  'wales': 'GB',
  'northern ireland': 'GB',
  'usa': 'US',
  'us': 'US',
  'holland': 'NL',
  'czech republic': 'CZ',
  'turkey': 'TR',
}

/**
 * The country at the end of a location such as "Utrecht, Netherlands", as a
 * first guess for the candidate to correct. Null when it is not clear.
 */
export function guessCountry(location: string | null | undefined): string | null {
  const last = (location ?? '').split(',').at(-1)!.trim().toLowerCase().replace(/^the /, '')
  if (!last) return null
  return (
    ALIASES[last] ?? COUNTRY_CODES.find((code) => countryName(code).toLowerCase() === last) ?? null
  )
}
