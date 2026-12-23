import { STAGE_LABELS } from '#domain/pipeline'
import type { ApplicationStatus } from '#models/application'

/**
 * What a team reads in Slack or Microsoft Teams, and where it may be sent.
 * docs/slack-and-teams.md says which pages of the two services this follows.
 */

export const CHAT_SERVICES = { slack: 'Slack', teams: 'Microsoft Teams' } as const
export type ChatService = keyof typeof CHAT_SERVICES

/** What an address can ask for: some of the events of the webhooks for programs. */
export const CHAT_EVENTS = {
  'application.received': 'Somebody applied',
  'interview.finished': 'Somebody finished a written interview',
} as const
export type ChatEvent = keyof typeof CHAT_EVENTS
export const CHAT_EVENT_KEYS = Object.keys(CHAT_EVENTS) as ChatEvent[]

/**
 * At most one message in this time per address, with everything that has come
 * up since the last one. Teams takes 100 messages an hour and 150 in two.
 */
export const GROUP_SECONDS = 60
/** More than this are counted and not named. */
export const NAMED_MAX = 10
/** Teams' addresses are longer than 255 characters. */
export const CHAT_ADDRESS_MAX = 2000

/* --------------------------------------------------------------- addresses */

const SLACK_HOSTS = ['hooks.slack.com', 'hooks.slack-gov.com']
/** Where the Power Platform runs workflows: for everybody, US government (3), China. */
const TEAMS_DOMAINS = [
  '.api.powerplatform.com',
  '.api.gov.powerplatform.microsoft.us',
  '.api.high.powerplatform.microsoft.us',
  '.api.appsplatform.us',
  '.api.powerplatform.partner.microsoftonline.cn',
]
/** Addresses people still have from before, which nobody answers at any more. */
const OLD_CONNECTORS = ['.webhook.office.com', 'outlook.office.com', 'outlook.office365.com']
const OLD_WORKFLOWS = ['.logic.azure.com', '.logic.azure.us', '.logic.azure.cn']

const isIn = (host: string, domains: string[]) =>
  domains.some((domain) => (domain.startsWith('.') ? host.endsWith(domain) : host === domain))

/**
 * Whose address this is, or why it cannot be used. What it says never repeats
 * the address: whoever has one can write into the channel.
 */
export function readChatAddress(
  text: string
): { service: ChatService; url: string } | { problem: string } {
  if (!URL.canParse(text)) return { problem: 'Paste the whole address, with https://' }
  const url = new URL(text)
  const host = url.hostname
  if (url.protocol !== 'https:') return { problem: 'The address must start with https://' }
  if (url.username || url.password || url.port) {
    return { problem: 'This is not an address as Slack or Teams make them. Copy it again' }
  }
  // What comes after a # is never sent.
  url.hash = ''

  if (isIn(host, SLACK_HOSTS)) {
    return /^\/services\/\w+\/\w+\/\w+$/.test(url.pathname)
      ? { service: 'slack', url: url.href }
      : {
          problem:
            'This is not the address of an incoming webhook in Slack. Those have /services/ and three codes in them',
        }
  }
  if (isIn(host, TEAMS_DOMAINS)) {
    return url.pathname.includes('/workflows/') && url.searchParams.get('sig')
      ? { service: 'teams', url: url.href }
      : {
          problem:
            'This address does not let us in. Let “Anyone” trigger the workflow in Teams and copy the whole address again',
        }
  }
  if (isIn(host, OLD_CONNECTORS)) {
    return {
      problem:
        'Microsoft has switched off addresses of this kind. Make a new one with the Workflows app in Teams',
    }
  }
  if (isIn(host, OLD_WORKFLOWS)) {
    return {
      problem:
        'Microsoft has replaced addresses of this kind. Open the workflow in Teams and copy its new address',
    }
  }
  return {
    problem:
      'This is not an address of Slack or of Workflows in Microsoft Teams. For a program of your own, add a webhook under “API and webhooks”',
  }
}

/** Enough to tell two addresses apart, and too little to use one. */
export function shortAddress(url: string): string {
  return `${new URL(url).host} … ${url.slice(-4)}`
}

/** What Slack answers when an address will not work again, whatever we do. */
const SLACK_IS_GONE = [
  'no_service',
  'no_service_id',
  'no_active_hooks',
  'no_team',
  'team_disabled',
  'invalid_token',
  'channel_not_found',
  'channel_is_archived',
]
export function isGoneForGood(service: ChatService, status: number, answer: string): boolean {
  return service === 'slack' && status >= 400 && SLACK_IS_GONE.includes(answer.trim())
}

/* ---------------------------------------------------------------- messages */

export type ChatNews = {
  event: ChatEvent
  /** Typed by strangers, and by the company. */
  name: string
  advert: string
  stage: ApplicationStatus
  /** Ours. */
  url: string
}

/** Keeps what surrounds it from being read as one thing, and is not seen. */
const JOINER = '\u2060'
/** Line breaks and other control characters, and halves of pairs. */
const CONTROL = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/gu
/** Invisible ones, and marks that turn the direction of a text. The joiners that Persian names need stay. */
const UNSEEN =
  /[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu

/**
 * A name or a title on one line of its own, which no program takes for a link,
 * a mention or a command. It goes into fields that are not parsed anyway;
 * this is for the apps that look for links and names in any text.
 */
export function plainText(text: string, max: number): string {
  const line = text
    .replace(CONTROL, ' ')
    .replace(UNSEEN, '')
    // Letters with a tower of accents reach into the lines above.
    .replace(/(\p{M}{4})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  const letters = [...line]
  const short = letters.length > max ? `${letters.slice(0, max - 1).join('')}…` : line
  return short
    .replace(/[@<]|\{(?=\{)|\](?=\()|:(?=\/\/)/g, `$&${JOINER}`)
    .replace(/(?<=[\p{L}\p{N}])\.(?=\p{L}{2})/gu, `.${JOINER}`)
}

/** https://docs.slack.dev/messaging/formatting-message-text/#escaping */
export function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

const nameOf = ({ name }: ChatNews) => plainText(name, 80) || 'Somebody'
const aboutOf = ({ advert, stage }: ChatNews) => ({
  advert: plainText(advert, 100),
  stage: STAGE_LABELS[stage],
})

function headingOf(event: ChatEvent, total: number): string {
  if (event === 'application.received') {
    return total === 1 ? 'New application' : `${total} new applications`
  }
  return total === 1
    ? 'A written interview is finished'
    : `${total} written interviews are finished`
}

type Group = { heading: string; shown: ChatNews[]; more: string | null }

/** By event, and with ten names in all. */
function groupsOf(news: ChatNews[]): Group[] {
  let room = NAMED_MAX
  return CHAT_EVENT_KEYS.flatMap((event) => {
    const all = news.filter((one) => one.event === event)
    if (!all.length) return []
    const shown = all.slice(0, room)
    room -= shown.length
    const rest = all.length - shown.length
    const more = rest ? (shown.length ? `and ${rest} more` : 'See them on the site') : null
    return [{ heading: headingOf(event, all.length), shown, more }]
  })
}

const OPEN = 'Open the application'

/**
 * The body of a request that posts these news. Names and titles only stand in
 * fields that are not parsed: text elements in Slack, text runs in Teams.
 */
export function newsMessage(service: ChatService, news: ChatNews[], overview: string): object {
  const groups = groupsOf(news)
  return service === 'slack' ? slackNews(groups, news, overview) : teamsNews(groups, overview)
}

export function testMessage(service: ChatService, page: string): object {
  const heading = 'This is a test'
  const text = 'News about applications will appear here. No reply is read.'
  const link = 'See the settings'
  if (service === 'slack') {
    return slackMessage(`${heading}. ${text}`, [
      section([bold(heading), { type: 'text', text: `\n${text} ` }, slackLink(page, link)]),
    ])
  }
  return teamsMessage([
    title(heading),
    { type: 'TextBlock', text, wrap: true },
    teamsLink(page, link),
  ])
}

/* Slack: https://docs.slack.dev/reference/block-kit/blocks/rich-text-block */

const section = (elements: object[]) => ({ type: 'rich_text_section', elements })
const bold = (text: string) => ({ type: 'text', text, style: { bold: true } })
const slackLink = (url: string, text: string) => ({ type: 'link', url, text })

/** `text` is what notifications and screen readers get, and it is parsed. */
function slackMessage(text: string, elements: object[]) {
  return {
    text: escapeSlack(text),
    blocks: [{ type: 'rich_text', elements }],
    unfurl_links: false,
    unfurl_media: false,
  }
}

function slackNews(groups: Group[], news: ChatNews[], overview: string) {
  const [first] = news
  const summary =
    news.length === 1
      ? `${groups[0].heading}: ${nameOf(first)}, ${aboutOf(first).advert}`
      : groups.map(({ heading }) => heading).join(', ')
  return slackMessage(
    summary,
    groups.flatMap(({ heading, shown, more }) => [
      section([bold(heading)]),
      ...(shown.length
        ? [
            {
              type: 'rich_text_list',
              style: 'bullet',
              elements: shown.map((one) => {
                const { advert, stage } = aboutOf(one)
                return section([
                  bold(nameOf(one)),
                  { type: 'text', text: ` · ${stage} · ${advert} · ` },
                  slackLink(one.url, OPEN),
                ])
              }),
            },
          ]
        : []),
      ...(more ? [section([slackLink(overview, more)])] : []),
    ])
  )
}

/* Teams: https://learn.microsoft.com/connectors/teams/#microsoft-teams-webhook */

const title = (text: string) => ({
  type: 'TextBlock',
  text,
  weight: 'Bolder',
  size: 'Medium',
  wrap: true,
})
/** Markdown, so nothing but our own words and addresses may be in it. */
const teamsLink = (url: string, text: string) => ({
  type: 'TextBlock',
  text: `[${text}](${url})`,
  wrap: true,
  spacing: 'None',
})

function teamsMessage(body: object[]) {
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.2',
          body,
        },
      },
    ],
  }
}

function teamsNews(groups: Group[], overview: string) {
  return teamsMessage(
    groups.flatMap(({ heading, shown, more }) => [
      title(heading),
      ...shown.flatMap((one) => {
        const { advert, stage } = aboutOf(one)
        return [
          {
            type: 'RichTextBlock',
            inlines: [
              { type: 'TextRun', text: nameOf(one), weight: 'Bolder' },
              { type: 'TextRun', text: ` · ${stage} · ${advert}` },
            ],
          },
          teamsLink(one.url, OPEN),
        ]
      }),
      ...(more ? [teamsLink(overview, more)] : []),
    ])
  )
}

/* ----------------------------------------------------------------- waiting */

const LONGEST_WAIT = 24 * 60 * 60

/**
 * Seconds that a server asked us to wait, or null. The header has seconds or
 * a date. A day at most, so that a wrong one does not stop us for ever.
 */
export function secondsToWait(header: string | null, now = Date.now()): number | null {
  if (!header) return null
  const text = header.trim()
  const seconds = /^\d+$/.test(text) ? Number(text) : Math.ceil((Date.parse(text) - now) / 1000)
  return seconds > 0 ? Math.min(seconds, LONGEST_WAIT) : null
}
