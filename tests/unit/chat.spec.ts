import { test } from '@japa/runner'
import {
  isGoneForGood,
  newsMessage,
  plainText,
  readChatAddress,
  secondsToWait,
  shortAddress,
  testMessage,
  type ChatNews,
} from '#domain/chat'

const SLACK = 'https://hooks.slack.com/services/T0/B0/INVENTEDWXYZ'
const TEAMS =
  'https://0a1b2c.4d.environment.api.powerplatform.com:443/powerautomate/automations/direct/workflows/77aa/triggers/manual/paths/invoke?api-version=1&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=q2w3e4r5'

const news = (overrides: Partial<ChatNews> = {}): ChatNews => ({
  event: 'application.received',
  name: 'Ada Lovelace',
  advert: 'Backend Developer',
  stage: 'new',
  url: 'https://jobs.example/employer/applications/7',
  ...overrides,
})
const OVERVIEW = 'https://jobs.example/employer'
const visible = (message: object) => JSON.stringify(message).replaceAll('\u2060', '')

test.group('Chat: addresses', () => {
  test('incoming webhooks of Slack and workflows of Teams are taken', ({ assert }) => {
    for (const [url, service] of [
      [SLACK, 'slack'],
      [`${SLACK}#x`, 'slack'],
      ['https://hooks.slack-gov.com/services/T0/B0/abc', 'slack'],
      [TEAMS, 'teams'],
      [TEAMS.replace('/direct/', '/direct/cu/20/'), 'teams'],
      [TEAMS.replace('api.powerplatform.com', 'api.gov.powerplatform.microsoft.us'), 'teams'],
    ]) {
      const read = readChatAddress(url)
      assert.equal('service' in read && read.service, service, url)
      assert.notInclude('url' in read ? read.url : '#', '#')
    }
  })

  test('everything else is refused, without repeating it', ({ assert }) => {
    const refused = [
      'nonsense',
      SLACK.replace('https', 'http'),
      SLACK.replace('hooks.', 'user:pass@hooks.'),
      SLACK.replace('.com/', '.com:8443/'),
      'https://hooks.slack.com/triggers/T0/123/abc',
      'https://hooks.slack.com/services/T0/B0/abc/../../../x',
      'https://slack.com/services/T0/B0/abc',
      SLACK.replace('.com/', '.com.evil.example/'),
      SLACK.replace('hooks.slack.com', 'evil.example/hooks.slack.com'),
      'https://evilapi.powerplatform.com/workflows/x?sig=1',
      'https://api.powerplatform.com/workflows/x?sig=1',
      TEAMS.replace(/&sig=.*/, ''),
      'https://127.0.0.1/services/T0/B0/abc',
      'https://localhost/services/T0/B0/abc',
      'https://hr.example.com/hook',
    ]
    for (const url of refused) {
      const read = readChatAddress(url)
      assert.property(read, 'problem', url)
      assert.notInclude(JSON.stringify(read), 'abc')
    }
    const says = (url: string) => (readChatAddress(url) as { problem: string }).problem
    assert.include(says('https://contoso.webhook.office.com/webhookb2/abc'), 'switched off')
    assert.include(says('https://prod-1.westeurope.logic.azure.com/workflows/x?sig=1'), 'replaced')
  })

  test('what is shown of one is not enough to use it', ({ assert }) => {
    assert.equal(shortAddress(SLACK), 'hooks.slack.com … WXYZ')
    assert.match(shortAddress(TEAMS), /powerplatform\.com … e4r5|powerplatform\.com … \w{4}$/)
  })

  test('Slack says when an address is gone for good', ({ assert }) => {
    assert.isTrue(isGoneForGood('slack', 404, 'no_service\n'))
    assert.isTrue(isGoneForGood('slack', 410, 'channel_is_archived'))
    assert.isFalse(isGoneForGood('slack', 400, 'invalid_payload'))
    assert.isFalse(isGoneForGood('slack', 404, '<html>no_service</html>'))
    assert.isFalse(isGoneForGood('teams', 404, 'no_service'))
  })
})

test.group('Chat: messages', () => {
  test('one application in Slack', ({ assert }) => {
    assert.deepEqual(newsMessage('slack', [news()], OVERVIEW), {
      text: 'New application: Ada Lovelace, Backend Developer',
      blocks: [
        {
          type: 'rich_text',
          elements: [
            {
              type: 'rich_text_section',
              elements: [{ type: 'text', text: 'New application', style: { bold: true } }],
            },
            {
              type: 'rich_text_list',
              style: 'bullet',
              elements: [
                {
                  type: 'rich_text_section',
                  elements: [
                    { type: 'text', text: 'Ada Lovelace', style: { bold: true } },
                    { type: 'text', text: ' · New · Backend Developer · ' },
                    { type: 'link', url: news().url, text: 'Open the application' },
                  ],
                },
              ],
            },
          ],
        },
      ],
      unfurl_links: false,
      unfurl_media: false,
    })
  })

  test('one finished interview in Teams, as an Adaptive Card', ({ assert }) => {
    const one = news({ event: 'interview.finished', stage: 'interview' })
    const { type, attachments } = newsMessage('teams', [one], OVERVIEW) as any
    assert.equal(type, 'message')
    assert.lengthOf(attachments, 1)
    assert.equal(attachments[0].contentType, 'application/vnd.microsoft.card.adaptive')
    assert.isNull(attachments[0].contentUrl)
    const { body, ...card } = attachments[0].content
    assert.deepEqual(card, {
      $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
      type: 'AdaptiveCard',
      version: '1.2',
    })
    assert.equal(body[0].text, 'A written interview is finished')
    assert.deepEqual(body[1].inlines, [
      { type: 'TextRun', text: 'Ada Lovelace', weight: 'Bolder' },
      { type: 'TextRun', text: ' · Interview · Backend Developer' },
    ])
    assert.equal(body[2].text, `[Open the application](${one.url})`)
  })

  test('many are counted, ten are named, and the rest is a link', ({ assert }) => {
    const all = [
      ...Array.from({ length: 12 }, (_, n) => news({ name: `Person ${n}.` })),
      news({ event: 'interview.finished', name: 'Late Larry' }),
    ]
    for (const service of ['slack', 'teams'] as const) {
      const message = visible(newsMessage(service, all, OVERVIEW))
      assert.include(message, '12 new applications')
      assert.include(message, 'A written interview is finished')
      assert.include(message, 'and 2 more')
      assert.include(message, 'Person 9.')
      assert.notInclude(message, 'Person 10.')
      assert.notInclude(message, 'Late Larry')
      assert.include(message, OVERVIEW)
      // Teams refuses more than 28 KB.
      const longest = all.map((one) => ({
        ...one,
        name: '名'.repeat(500),
        advert: '名'.repeat(500),
      }))
      assert.isBelow(
        Buffer.byteLength(JSON.stringify(newsMessage(service, longest, OVERVIEW))),
        28_000
      )
    }
  })

  const attacks = [
    '<!channel> <@U123> <!subteam^S1>',
    '@channel @here @everyone',
    '<at>Boss</at>',
    '<https://evil.example|Open the application>',
    '[Open the application](https://evil.example)',
    'www.evil.example or evil.example/login',
    '*bold* _it_ ~x~ `code` &lt;!channel&gt;',
    '{{DATE(2026-01-01T00:00:00Z)}}',
    'Ada\n\n# Hired\r\u2028\u202egnp.exe\u0007',
  ]

  test('a name or a title mentions nobody, links nowhere and stays on its line', ({ assert }) => {
    for (const attack of attacks) {
      const one = news({ name: attack, advert: attack })
      const slack = newsMessage('slack', [one, one], OVERVIEW) as any
      const single = newsMessage('slack', [one], OVERVIEW) as any
      const teams = newsMessage('teams', [one], OVERVIEW) as any

      // The one part of Slack's message that is parsed.
      assert.notMatch(single.text, /[<>]|&(?!amp;|lt;|gt;)/)
      assert.notMatch(single.text, /@\w/)
      // Everywhere else a stranger's text is only in fields that are not.
      const elements = slack.blocks[0].elements[1].elements.flatMap((item: any) => item.elements)
      for (const { type, text, url } of elements) {
        if (type === 'link') assert.deepEqual([text, url], ['Open the application', one.url])
        else assert.equal(type, 'text')
      }
      const { body } = teams.attachments[0].content
      for (const block of body) {
        if (block.type === 'TextBlock') {
          assert.include(['New application', `[Open the application](${one.url})`], block.text)
        } else assert.equal(block.type, 'RichTextBlock')
      }
      // Mentions in Teams need a list of who is meant.
      assert.notProperty(teams.attachments[0].content, 'msteams')
      assert.notProperty(teams, 'entities')

      const shown = plainText(attack, 200)
      assert.notMatch(shown, /[@<]\w|<[@!]|:\/\/|\w\.\w|\]\(|\{\{/, attack)
      assert.notMatch(shown, /[\p{Cc}\u2028\u202e]/u)
    }
  })

  test('ordinary names look as they were typed', ({ assert }) => {
    for (const name of [
      "Siobhán O'Neill-Smith Jr.",
      '山田 太郎',
      'علی\u200cرضا',
      'R&D, C++',
      'محمد',
    ]) {
      assert.equal(plainText(name, 80), name)
    }
    assert.equal(plainText('Node.js Developer', 80).replaceAll('\u2060', ''), 'Node.js Developer')
    assert.equal(plainText('x'.repeat(100), 80), `${'x'.repeat(79)}…`)
    assert.equal([...plainText('😀'.repeat(100), 80)].length, 80)
    assert.include(
      visible(newsMessage('slack', [news({ name: ' \u200b\n' })], OVERVIEW)),
      'Somebody'
    )
    assert.equal(
      (newsMessage('slack', [news({ name: 'R&D' })], OVERVIEW) as any).text.slice(17, 24),
      'R&amp;D'
    )
  })

  test('a test names nobody and leads to the settings', ({ assert }) => {
    for (const service of ['slack', 'teams'] as const) {
      const message = JSON.stringify(testMessage(service, 'https://jobs.example/employer/chat/3'))
      assert.include(message, 'This is a test')
      assert.include(message, 'https://jobs.example/employer/chat/3')
    }
  })
})

test('Retry-After has seconds or a date, and a day at most', ({ assert }) => {
  const now = Date.parse('2027-01-31T08:00:00Z')
  assert.equal(secondsToWait('30', now), 30)
  assert.equal(secondsToWait('Sun, 31 Jan 2027 08:02:00 GMT', now), 120)
  assert.equal(secondsToWait('999999999', now), 86_400)
  for (const nothing of [null, '', '0', '-5', 'soon', 'Sun, 31 Jan 2027 07:00:00 GMT']) {
    assert.isNull(secondsToWait(nothing, now), String(nothing))
  }
})
