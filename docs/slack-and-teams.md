# Slack and Microsoft Teams

A company can have news about applications posted in a channel of its team: that
somebody applied, and that somebody finished a written interview. An owner
connects a channel on **Company → Slack and Teams** (`/employer/chat`); people
find the way there from their notification settings too.

It is delivered by the webhooks of [public-api.md](public-api.md#webhooks).
This page has what is different for a chat.

## Connecting a channel

**Slack**: an app of the workspace with "Incoming Webhooks" switched on, and a
webhook added to the channel. The address begins with
`https://hooks.slack.com/services/`.

**Teams**: in the menu of the channel "Workflows", the template that sends
webhook alerts to a channel, and "Anyone" as who may trigger it. The workflow
belongs to a person. Without a second owner it can stop when that person leaves
([Microsoft](https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook)).

There is one channel for all adverts, and each advert can have its own.
**The advert's channel wins**: its news is posted there and nowhere else, also
when it is switched off or wants only one of the two events. What was meant for
a small channel must not turn up in a big one. Disconnecting it sends the news
to the channel for all adverts again.

"Send a test" posts a message that names nobody. The page has the latest twenty
news with what became of each.

## What a message says

The name, the stage at the time of sending, the title of the advert and a link
that needs a sign-in. A channel has more readers than the company has people
here, so there is no CV, score, contact detail or anything the applicant wrote,
and it does not say why an interview ended. One that broke off is not posted;
the email and the bell say so.

Nothing is posted

- about somebody who has deleted their account by the time of sending,
- about applications from before the form said that a copy may leave this site
  (`applications.fetchable`),
- for a company that is suspended or has nobody left.

**What was posted stays.** A webhook can only add messages, so nobody here can
take a name out of a channel again. The form, the privacy page and the page for
owners say so.

### Text from strangers

Anybody can type `<!channel>` as their name. So names and titles only go into
fields that the services do not parse:

| Service | Field                                                                                                     | Parsed?                                                                                                                                                           |
| ------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Slack   | `text` elements of a [rich text block](https://docs.slack.dev/reference/block-kit/blocks/rich-text-block) | Links and mentions are elements of their own there                                                                                                                |
| Slack   | The top-level `text`, for notifications and screen readers                                                | Yes: `&`, `<`, `>` are [escaped](https://docs.slack.dev/messaging/formatting-message-text/)                                                                       |
| Teams   | `TextRun` in a `RichTextBlock`                                                                            | [No Markdown](https://learn.microsoft.com/adaptive-cards/authoring-cards/text-features). A mention also needs an entry in `msteams.entities`, which we never send |

Our own headings and links are the only text in fields with Markdown. On top of
that `plainText` in `app/domain/chat.ts` puts a name on one line, cuts it at 80
characters (titles at 100), takes out control characters and marks that turn
the direction of the text, and puts an invisible word joiner into what looks
like a link or a mention, because apps also look for those in plain text.
"Node.js" looks as before.

## Which addresses

The host decides what is sent, and there are no others. Checked in December 2026:

| Service           | Hosts                                                                                                                                                                                                          | Source                                                                                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Slack             | `hooks.slack.com`, `hooks.slack-gov.com`                                                                                                                                                                       | [Incoming webhooks](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/), [GovSlack](https://docs.slack.dev/govslack/) |
| Teams (Workflows) | `*.api.powerplatform.com`; for governments `*.api.gov.powerplatform.microsoft.us`, `*.api.high.powerplatform.microsoft.us`, `*.api.appsplatform.us`; in China `*.api.powerplatform.partner.microsoftonline.cn` | [Domains of the trigger "When an HTTP request is received"](https://learn.microsoft.com/power-automate/ip-address-configuration)              |

GovSlack's documentation names the domain and not the host, so
`hooks.slack-gov.com` is our reading of it.

Two older kinds are refused with a sentence on what to do:

- `*.webhook.office.com` and `outlook.office.com`: the connectors of Office 365
  [were retired in May 2026](https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook).
- `*.logic.azure.com`: such addresses of workflows
  [stopped working on 30 November 2025](https://learn.microsoft.com/troubleshoot/power-platform/power-automate/flow-run-issues/triggers-troubleshoot)
  and were replaced. The same page says that the new ones can be longer than
  255 characters; we take 2,000.

An address of Slack has to have `/services/` and three codes, because those of
Slack's own workflows (`/triggers/`) want another message. One of Teams needs
its signature `sig`; without it the workflow asks for a sign-in we do not have.

The request still goes through `safeFetch`, which refuses private addresses
wherever a name leads, see
[llm-usage.md](llm-usage.md#requests-to-addresses-from-strangers).

### The address is a secret

Whoever has it can write into the channel. So it is stored encrypted with
`APP_KEY`, and `webhooks.url` has only `https://` and the host. The pages show the
host and the last four characters. Logs, the queue, the audit log, emails and
the public API have none of it. The forms send it as JSON, because Inertia keeps
the fields of a form with a mistake in the session. To change it, enter a new
one. If `APP_KEY` changes, the page asks for it again.

## What the services get

Slack: `{ text, blocks: [{ type: 'rich_text', … }] }`. Teams: a message with one
Adaptive Card of version 1.2 as the attachment, which is what the
[trigger for webhooks](https://learn.microsoft.com/connectors/teams/#microsoft-teams-webhook)
takes.

"Posted" means that the service said 2xx. A workflow of Teams says so before it
has posted anything. If a message does not appear, the runs of the workflow in
Teams say why; we cannot see that.

## Not too many

Slack takes [one message a second](https://docs.slack.dev/apis/web-api/rate-limits/)
per channel, Teams
[4 a second, 60 in 30 seconds, 100 an hour and 150 in two](https://learn.microsoft.com/microsoftteams/platform/webhooks-and-connectors/how-to/connectors-using#rate-limiting-for-connectors).
Fewer are better for the people in it as well.

- **One message a minute** per address. The first news goes out at once; what comes
  up in the next minute goes into one message, a minute or two later. It counts
  everybody, names ten and links to the rest.
- **`Retry-After`** of a 429 or 503 is respected, up to a day
  (`webhooks.held_until`). Nothing is sent to that address before, not even a
  test. Webhooks for programs do the same now, except for their tests and last tries.

## When it does not work

The tries are those of every webhook: eight in two days. What waits goes along
with the next message that is posted, so nobody gets a pile of old ones.

An address switches itself off

- at once, when Slack answers with one of the words it has for an address that
  is gone (`no_service`, `channel_is_archived` and others), or
- when it has accepted nothing for three days.

The owners get an email (`webhook_off`, the one of the other webhooks with its
own text) and an entry at the bell, and the page says it in red. A new address
switches it on again. News from the time while it was off is not posted later;
the emails and the bell had them. Tests do not count.

## How it works inside

`tellCompany` in `app/services/company_news.ts` hears of every new application
and finished interview, and calls `tellChannels` (`app/services/chat_news.ts`)
in the same transaction. That picks the channel and stores one row in
`webhook_deliveries` with a job of the kind `webhook`.

| Shared with the webhooks for programs                                                                                                      | Only for a chat                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| The tables, the job with its lane and tries, `safeFetch`, holding back, switching off, the mail about it, the test, the log of thirty days | The address, encrypted. The message. One for all that waits. Which channel. Slack's words for "gone" |
|                                                                                                                                            | No signature and no secret: the address is the key. No `application.erased` and no "send again"      |

One message for many works without a job of its own kind. Every event has its row
and its job. The first job locks the address, takes all rows that wait, and
sets `grouped_until` a minute ahead, which also keeps other workers out while it
sends. The other jobs find their row delivered and end, or find the minute not
over and come back after it.

To try it without Slack or Teams, replace the request with `setWebhookFetch` as
the tests do. There is no demo channel, because it would post to somebody. No
variables have to be set.

### Routes

Below `/employer/chat`, for owners. Those marked with * need a confirmed email
address and a company that is not suspended.

| Method | Path          | What                                                           |
| ------ | ------------- | -------------------------------------------------------------- |
| GET    | `/`           | The channels, and how to get an address                        |
| POST   | `/` *         | Connect one: `url`, `events`, `jobId`; JSON                    |
| GET    | `/:id`        | Settings and the latest news                                   |
| POST   | `/:id` *      | Change it: `events`, and `url` if there is a new address; JSON |
| POST   | `/:id/on` *   | Switch it on                                                   |
| POST   | `/:id/off`    | Switch it off                                                  |
| POST   | `/:id/test` * | Post a test, 20 an hour per company                            |
| DELETE | `/:id`        | Disconnect it: the address and the log are deleted             |

### Tables

No table of its own. New columns in `webhooks`:

- `service`: `program`, `slack` or `teams`
- `job_id`: the one advert it is about, null for all that have none of their own.
  A company has one of those, and an advert one.
- `grouped_until`: the next message goes out after this

For a chat `url` has only the server and `secret` the whole address, encrypted.
`off_reason` can also be `gone`. In `webhook_deliveries`, `error` can also be
`grouped`, `sealed` (the address cannot be read) and `no_person` (the account was
deleted).
