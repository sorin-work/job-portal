/**
 * From the pieces of text in a PDF to text in the order a person reads it.
 * A PDF only knows what stands where; words, lines and columns are guessed
 * from the positions.
 */

/** A piece of text and where it stands, in points from the top left. */
export type PdfText = {
  text: string
  x: number
  /** The baseline. */
  y: number
  width: number
  height: number
  rightToLeft: boolean
  /** Runs up or down the page. */
  turned: boolean
}
export type PdfPage = { width: number; height: number; texts: PdfText[] }

/** Pieces that stand close together on one line. */
type Segment = { from: number; to: number; text: string }
type Row = { y: number; height: number; segments: Segment[] }

/** Fewer rows than this next to each other are not worth calling columns. */
const COLUMN_ROWS = 5
const COLUMN_STEP = 3

const DATE_WORDS =
  /\b(present|now|current|today|since|until|till|heute|seit|bis|aujourd|actual|oggi|heden)\b/giu

/**
 * Nothing but a date or a range of dates. "03/2021 - present" is, "Berlin,
 * 2021" is not.
 */
function isDateOnly(text: string) {
  if (!/(19|20)\d{2}|\d[/.]\d{2}\b/.test(text)) return false
  const letters = text.replace(DATE_WORDS, '').match(/\p{L}+/gu) ?? []
  // Up to two words: the months.
  return letters.length <= 2 && letters.every((word) => word.length <= 10)
}

function toRows(texts: PdfText[]): Row[] {
  const sorted = [...texts].sort((a, b) => a.y - b.y || a.x - b.x)
  const lines: PdfText[][] = []
  for (const text of sorted) {
    const line = lines.at(-1)
    // Raised and lowered text still belongs to its line.
    if (line && text.y - line[0].y <= Math.min(text.height, line[0].height) * 0.4) line.push(text)
    else lines.push([text])
  }
  return lines.map((line) => {
    line.sort((a, b) => a.x - b.x)
    const height = Math.max(...line.map((text) => text.height))
    const rightToLeft = line.filter((text) => text.rightToLeft).length > line.length / 2
    const groups: PdfText[][] = []
    for (const text of line) {
      const last = groups.at(-1)?.at(-1)
      if (last && text.x - (last.x + last.width) < height * 1.2) groups.at(-1)!.push(text)
      else groups.push([text])
    }
    const segments = groups.map((group) => ({
      from: group[0].x,
      to: Math.max(...group.map((text) => text.x + text.width)),
      text: joinWords(group, height, rightToLeft),
    }))
    return { y: line[0].y, height, segments: rightToLeft ? segments.reverse() : segments }
  })
}

function joinWords(group: PdfText[], height: number, rightToLeft: boolean) {
  let out = ''
  for (const [index, text] of (rightToLeft ? [...group].reverse() : group).entries()) {
    if (index > 0) {
      const other = rightToLeft ? group[group.length - index] : group[index - 1]
      const gap = rightToLeft ? other.x - (text.x + text.width) : text.x - (other.x + other.width)
      if (gap > height * 0.12 && !/\s$/.test(out) && !/^\s/.test(text.text)) out += ' '
    }
    out += text.text
  }
  return out.replace(/\s+/g, ' ').trim()
}

type Split = { first: number; last: number; x: number; score: number }

/**
 * The best place to cut rows into a left and a right column: the longest run
 * of rows that nothing crosses, with enough text on both sides.
 */
function findColumns(rows: Row[], width: number): Split | null {
  let best: Split | null = null
  for (let x = width * 0.15; x <= width * 0.85; x += COLUMN_STEP) {
    let run = { first: 0, left: 0, right: 0 }
    const close = (last: number) => {
      const score = Math.min(run.left, run.right)
      if (score >= COLUMN_ROWS && score > (best?.score ?? 0)) {
        const split = { first: run.first, last, x, score }
        if (!isTable(rows, split)) best = split
      }
    }
    rows.forEach((row, index) => {
      if (row.segments.some((segment) => segment.from < x && segment.to > x)) {
        close(index - 1)
        run = { first: index + 1, left: 0, right: 0 }
        return
      }
      if (row.segments.some((segment) => segment.to <= x)) run.left++
      if (row.segments.some((segment) => segment.from >= x)) run.right++
    })
    close(rows.length - 1)
  }
  return best
}

/**
 * Dates in a column of their own, next to the jobs they belong to. Reading
 * that column by column would tear every job from its dates.
 */
function isTable(rows: Row[], { first, last, x }: Split) {
  const sides: string[][] = [[], []]
  for (const row of rows.slice(first, last + 1)) {
    for (const segment of row.segments) sides[segment.from >= x ? 1 : 0].push(segment.text)
  }
  return sides.some((texts) => texts.filter(isDateOnly).length >= texts.length * 0.4)
}

function readRows(rows: Row[], width: number, depth = 0): string[] {
  const split = depth < 4 ? findColumns(rows, width) : null
  if (!split) return withGaps(rows)
  const inside = rows.slice(split.first, split.last + 1)
  const side = (right: boolean) =>
    inside
      .map((row) => ({
        ...row,
        segments: row.segments.filter((segment) => segment.from >= split.x === right),
      }))
      .filter((row) => row.segments.length > 0)
  return [
    ...readRows(rows.slice(0, split.first), width, depth + 1),
    '',
    ...readRows(side(false), width, depth + 1),
    '',
    ...readRows(side(true), width, depth + 1),
    '',
    ...readRows(rows.slice(split.last + 1), width, depth + 1),
  ]
}

/** One line per row, and an empty one where the page leaves some room. */
function withGaps(rows: Row[]) {
  return rows.flatMap((row, index) => {
    const line = row.segments.map((segment) => segment.text).join('  ')
    const above = rows[index - 1]
    return above && row.y - above.y > row.height * 2 ? ['', line] : [line]
  })
}

/**
 * Text that nobody sees is left out as far as the page gives it away: off the
 * page, or too small to read. White text on white cannot be told from here.
 */
function isVisible(text: PdfText, page: PdfPage) {
  const inside =
    text.x + text.width > 0 &&
    text.x < page.width &&
    text.y > 0 &&
    text.y - text.height < page.height
  return inside && text.height > page.height * 0.004
}

export function readPages(pages: PdfPage[]): string {
  return (
    pages
      .map((page) => {
        const visible = page.texts.filter((text) => isVisible(text, page))
        const lines = readRows(toRows(visible.filter((text) => !text.turned)), page.width)
        const turned = visible
          .filter((text) => text.turned)
          .map((text) => text.text.replace(/\s+/g, ' '))
        return [...lines, ...turned].join('\n')
      })
      .join('\n\n')
      .normalize('NFKC')
      // Icons come from fonts of their own and read as private characters.
      .replace(/[\p{Co}\p{Cn}\uFFFD]/gu, '')
      .replace(/[^\S\n]+$/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  )
}

/**
 * Whether there is enough to call it a CV. A scan has no text at all, or a
 * line that the scanner's software added; asking a model about that would
 * only make it invent a person.
 */
export function hasReadableText(text: string) {
  return (text.match(/\p{L}/gu)?.length ?? 0) >= 80
}

const PRIVATE_LABELS = [
  // Birth and age
  String.raw`date of birth|birth ?date|d\.?o\.?b\.?|place of birth|born (?:on|in)|age`,
  String.raw`geburts(?:datum|tag|ort)|geboren|alter`,
  String.raw`date de naissance|lieu de naissance|né(?:e)? le|âge`,
  String.raw`fecha de nacimiento|lugar de nacimiento|edad|data di nascita|luogo di nascita|età`,
  String.raw`data de nascimento|idade|geboortedatum|geboorteplaats|leeftijd|data nașterii|data nasterii|vârsta`,
  String.raw`data urodzenia|miejsce urodzenia|wiek|дата рождения|возраст|дата народження|вік`,
  // Nationality
  String.raw`nationality|citizenship|staatsangehörigkeit|staatsbürgerschaft|nationalität|nationalité`,
  String.raw`nacionalidad|nazionalità|nacionalidade|nationaliteit|naționalitate|cetățenie|narodowość|obywatelstwo|гражданство|громадянство`,
  // Gender, family, faith
  String.raw`gender|sex|geschlecht|sexe|sexo|sesso|geslacht|płeć|пол|стать`,
  String.raw`marital status|civil status|familienstand|situation (?:familiale|de famille)|état civil|estado civil|stato civile`,
  String.raw`burgerlijke staat|stare civilă|stan cywilny|семейное положение|сімейний стан`,
  String.raw`children|kinder|religion|konfession|religione|religión`,
].join('|')

/** "Date of birth: 14 June 1991", up to the end of the line or a separator. */
const PRIVATE_ENTRY = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:${PRIVATE_LABELS})\s*[:：][^\n|•·;]*[|•·;]?`,
  'giu'
)
/** The label alone on its line, with what it says on the next one. */
const PRIVATE_LINES = new RegExp(
  String.raw`^[^\S\n]?(?:${PRIVATE_LABELS})[^\S\n]*[:：]?[^\S\n]*$(?:\n[^\n]{0,30}$)?`,
  'gimu'
)
/** Said in a sentence. Only wordings that mean nothing else in a CV. */
const PRIVATE_SENTENCE = new RegExp(
  [
    String.raw`\b\d{2}[ -]years?[ -]old\b|\bborn (?:on|in)\b|\bI am (?:married|single|divorced|widowed)\b`,
    String.raw`\b(?:happily married|unmarried|married with|father of|mother of)\b`,
    String.raw`\b\d{2} Jahre alt\b|\bgeboren (?:am|in)\b|\b(?:ledig|verheiratet|geschieden|verwitwet)\b`,
    String.raw`\b\d{2} ans\b|\bné(?:e)? le\b|\b(?:célibataire|marié|mariée)(?!\p{L})`,
    String.raw`\b\d{2} años\b(?! de)|\b(?:soltero|soltera|casado|casada)\b`,
    String.raw`\b(?:\p{Lu}\p{L}+|EU) (?:citizen|national)\b(?! \p{Ll})`,
    String.raw`\b(?:nationality|marital status|date of birth)\b`,
  ].join('|'),
  'iu'
)

/**
 * Takes out what no employer needs and the law tells them not to ask for:
 * age, nationality, gender, family, faith. Many CVs state them, in a block
 * of labels at the top. Done before a model sees the text, and again on what
 * it wrote.
 */
export function withoutPrivateDetails(text: string): string {
  return text
    .replace(PRIVATE_LINES, '')
    .replace(PRIVATE_ENTRY, '')
    .split('\n')
    .map((line) =>
      PRIVATE_SENTENCE.test(line)
        ? line
            .split(/(?<=[.!?])\s+/)
            .filter((sentence) => !PRIVATE_SENTENCE.test(sentence))
            .join(' ')
        : line
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
